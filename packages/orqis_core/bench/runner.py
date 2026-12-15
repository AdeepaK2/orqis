"""Runs benchmark experiments: every task × condition × repeat as a real multi-agent workflow.

A *condition* is one orchestration setup (router, residency policy, preloading, optionally
one model for every agent). For each (repeat, task) the conditions run back to back in a
seeded random order, so slow drift (GPU temperature, background load) doesn't favour one
condition, and every comparison can be paired on the same task and repeat.

Trials run on their own orchestrator (own tools, history, agents, learned speeds and event bus) on
top of an engine's model manager, so an experiment can run inside the app without touching the user's
settings or History. Each trial gets a fresh copy of the task's files, starts with no model loaded (unless
``cold_start: false``), runs with approval checkpoints off and file/Python tools allowed,
and is then scored by the task's automatic checks.

Output, in ``experiments/results/<name>-<timestamp>/``:

- ``results.json``  metadata (config + hash, tasks hash, hardware, runtime, models, git commit),
                    every trial, and the summary
- ``trace.jsonl``   every engine event of every trial (step text deltas are counted, not stored)
- ``summary.md``    the summary as tables
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import platform
import shutil
import subprocess
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from orqis_core.agents.base_agent import AgentStore
from orqis_core.bench.checks import run_checks
from orqis_core.bench.experiment import ROUTERS, Condition, ExperimentConfig, TrialSpec, schedule  # noqa: F401 - re-exported
from orqis_core.bench.report import power_state, summary_markdown
from orqis_core.bench.stats import summarize
from orqis_core.bench.tasks import BENCH_DIR, load_tasks, tasks_hash
from orqis_core.config import REPO_ROOT, data_dir, load_yaml, results_dir
from orqis_core.engine import Engine, make_provider
from orqis_core.events import EventBus
from orqis_core.history.store import ConversationStore
from orqis_core.models.registry import load_models_config
from orqis_core.orchestration.orchestrator import OrchestrationConfig, Orchestrator
from orqis_core.resources.residency_policy import make_policy
from orqis_core.routing.stats import RoutingStats
from orqis_core.tools.registry import ToolRunner

RESULTS_DIR = results_dir()
_SKIP_IN_TRACE = {"step.delta", "resources.sample", "hello"}
BENCH_PERMISSIONS = {"fs.read": "allow", "fs.write": "allow", "python": "allow", "spreadsheet": "allow",
                     "fs.delete": "deny", "shell": "deny"}


ProgressFn = Callable[[str, dict[str, Any]], None | Awaitable[None]]


@dataclass
class _Recorder:
    """Collects one trial's events (draining the bus continuously so nothing is dropped)."""

    trial_id: str
    t0: float
    events: int = 0
    deltas: int = 0
    runtime_evictions: int = 0


class BenchmarkRunner:
    def __init__(self, config: ExperimentConfig, *, bench_dir: Path = BENCH_DIR, out_dir: Path | None = None,
                 engine_factory: Callable[[Path, EventBus], Engine] | None = None, progress: ProgressFn | None = None,
                 engine: Engine | None = None) -> None:
        self.config = config
        self.tasks = load_tasks(config.suites, bench_dir, config.tasks, config.limit)
        if not self.tasks:
            raise ValueError("No tasks selected")
        self.trials = schedule(config, self.tasks)
        stamp = time.strftime("%Y%m%d-%H%M%S")
        self.out = out_dir or RESULTS_DIR / f"{config.name}-{stamp}"
        self.engine_factory = engine_factory or self._real_engine
        self.progress = progress
        self.engine = engine  # a running engine to share (the app's); otherwise one is created and started
        self.results: list[dict[str, Any]] = []
        self.current: TrialSpec | None = None
        self.orch: Orchestrator | None = None
        self._stop = False
        self._abort = False

    # ---- engine ----------------------------------------------------------------------------
    @staticmethod
    def _real_engine(work: Path, bus: EventBus) -> Engine:
        """A stand-alone engine (command line), sharing the app's models, profiles and runtime store."""
        real = data_dir()
        data = work / "engine"
        data.mkdir(parents=True, exist_ok=True)
        for name in ("profiles.json", "model_overrides.json"):  # measured sizes/speeds and per-model settings
            if (real / name).is_file():
                shutil.copy2(real / name, data / name)
        cfg = load_models_config()
        return Engine.create(bus, provider=make_provider(cfg, real), models_config=cfg, data=data,
                             tools=ToolRunner(data / "tools.json", real, bus))

    def _bench_orchestrator(self, eng: Engine) -> Orchestrator:
        """An orchestrator of its own on the engine's model manager: default agents and orchestration settings,
        a tool runner allowed into the trial workspaces only, and separate history, learned speeds and events."""
        data = self.out / "work" / "data"
        data.mkdir(parents=True, exist_ok=True)
        real = eng.tools.scratch.parent  # the engine's data folder: the Python sandbox lives there
        bus = EventBus(queue_size=4096)
        orch = Orchestrator(eng.manager, ToolRunner(data / "tools.json", real, bus), AgentStore(data / "agents.json"),
                            ConversationStore(data / "history.db"), bus, OrchestrationConfig.load(),
                            RoutingStats(data / "routing_stats.json"))
        orch.gpu_busy_elsewhere = lambda: eng.chat.active is not None or eng.orchestrator.active is not None
        return orch

    async def _emit(self, kind: str, data: dict[str, Any]) -> None:
        if self.progress is None:
            return
        res = self.progress(kind, data)
        if asyncio.iscoroutine(res):
            await res

    def stop(self, now: bool = False) -> None:
        """Stop after the current trial, or (``now``) abandon it too. Finished trials are kept either way."""
        self._stop = True
        self._abort = self._abort or now

    # ---- metadata ----------------------------------------------------------------------------
    def _meta(self, eng: Engine) -> dict[str, Any]:
        return {**self._meta_base(eng), "power": power_state()}

    def _meta_base(self, eng: Engine) -> dict[str, Any]:
        info = eng.monitor.system_info()
        commit, dirty = None, None
        with contextlib.suppress(OSError, subprocess.SubprocessError):
            commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=REPO_ROOT, capture_output=True, text=True, check=False,
                                    timeout=10).stdout.strip() or None
            dirty = bool(subprocess.run(["git", "status", "--porcelain"], cwd=REPO_ROOT, capture_output=True, text=True, check=False,
                                        timeout=10).stdout.strip())
        models = {}
        for r in eng.registry.list():
            if r.installed:
                models[r.id] = {"name": r.spec.name, "file": r.spec.file, "quant": r.meta.quantization, "params": r.meta.size_label,
                                "ctx": r.ctx, "vram_gb": round(eng.manager.vram_needed(r)[0], 2), "profile": eng.profiles.get(r.id)}
        return {
            "name": self.config.name,
            "description": self.config.description,
            "config": self.config.to_dict(),
            "config_hash": self.config.hash(),
            "tasks": [t.id for t in self.tasks],
            "tasks_hash": tasks_hash(self.tasks),
            "trials_planned": len(self.trials),
            "hardware": {"os": info.os, "cpu": info.cpu_name, "cpu_threads": info.cpu_threads, "ram_gb": round(info.ram_total_gb, 1),
                         "gpu": info.gpu.name if info.gpu else None, "vram_gb": round(info.gpu.vram_total_gb, 2) if info.gpu else None,
                         "driver": info.gpu.driver if info.gpu else None, "vram_budget_gb": eng.hardware.vram_budget_gb},
            "runtime": eng.runtime_build,
            "models": models,
            "agents": {a.id: {"model": a.model, "tools": a.tools} for a in self.orch.agents.list()} if self.orch else {},
            "orchestration_defaults": load_yaml("orchestration.yaml"),
            "python": sys.version.split()[0],
            "platform": platform.platform(),
            "git_commit": commit,
            "git_dirty": dirty,
        }

    # ---- one trial ---------------------------------------------------------------------------
    def _configure(self, orch: Orchestrator, spec: TrialSpec, workspace: Path, default_models: dict[str, str]) -> None:
        c = spec.condition
        cfg = orch.config
        cfg.router, cfg.residency_policy, cfg.preload, cfg.allow_downgrade = c.router, c.residency_policy, c.preload, c.allow_downgrade
        cfg.approvals = False
        cfg.seed = (self.config.seed + spec.repeat) if self.config.sampling_seed else None
        cfg.reorder_steps = self.config.reorder_steps
        if self.config.reset_routing_stats:
            orch.stats = RoutingStats()
        orch.policy = make_policy(c.residency_policy)
        for agent_id, model in default_models.items():
            want = c.force_model or model
            if orch.agents.get(agent_id).model != want:
                orch.agents.update(agent_id, model=want)
        tools = orch.tools.settings
        tools.roots = [{"path": str(workspace), "mode": "readwrite"}]
        tools.permissions.update(BENCH_PERMISSIONS)
        tools.snapshot = False

    async def _drain(self, q: asyncio.Queue, rec: _Recorder, trace: Any, prefix: str | None = None) -> None:
        while True:
            e = await q.get()
            if prefix and not e.type.startswith(prefix):
                continue
            if e.type == "step.delta":
                rec.deltas += 1
                continue
            if e.type in _SKIP_IN_TRACE:
                continue
            if e.type == "model.evicted" and (e.data or {}).get("by") == "runtime":
                rec.runtime_evictions += 1
            line = {"trial": rec.trial_id, "t": round(e.ts - rec.t0, 3), "type": e.type, "data": e.data}
            trace.write(json.dumps(line, default=str, ensure_ascii=False) + "\n")
            rec.events += 1

    async def _sample_vram(self, eng: Engine, peak: list[float]) -> None:
        while True:
            with contextlib.suppress(Exception):
                s = eng.monitor.sample()
                if s.vram_used_gb is not None:
                    peak[0] = max(peak[0], s.vram_used_gb)
            await asyncio.sleep(0.25)

    async def _run_trial(self, eng: Engine, spec: TrialSpec, trace: Any, default_models: dict[str, str]) -> dict[str, Any]:
        orch = self.orch
        assert orch is not None
        workspace = self.out / "work" / spec.id
        if workspace.exists():
            shutil.rmtree(workspace)
        spec.task.write_files(workspace)
        self._configure(orch, spec, workspace, default_models)
        if self.config.cold_start:
            for mid in eng.manager.loaded_ids():
                await eng.manager.unload(mid)

        t0 = time.time()
        power = power_state()
        rec = _Recorder(spec.id, t0)
        q = orch.bus.subscribe()
        mq = eng.bus.subscribe()  # model load/unload/eviction events come from the shared model manager
        drains = [asyncio.create_task(self._drain(q, rec, trace)), asyncio.create_task(self._drain(mq, rec, trace, "model."))]
        peak = [0.0]
        sampler = asyncio.create_task(self._sample_vram(eng, peak))
        status, error, run_id = "failed", None, None
        try:
            info = await orch.start(spec.task.prompt, approvals=False)
            run_id = info["run_id"]
            deadline = time.monotonic() + self.config.timeout_s
            while orch.active == run_id:
                if self._abort:
                    await orch.stop(run_id)
                    status = "stopped"
                    break
                if time.monotonic() > deadline:
                    await orch.stop(run_id)
                    status = "timeout"
                    break
                await asyncio.sleep(0.1)
        except Exception as e:  # noqa: BLE001 - a broken trial is recorded, the experiment goes on
            error = f"{type(e).__name__}: {e}"
        finally:
            await asyncio.sleep(0.05)  # let the last events reach the drain
            for t in (sampler, *drains):
                t.cancel()
            for t in (sampler, *drains):
                with contextlib.suppress(asyncio.CancelledError):
                    await t
            orch.bus.unsubscribe(q)
            eng.bus.unsubscribe(mq)

        wf = orch.get(run_id) if run_id else None
        if wf is not None and status not in ("timeout", "stopped"):
            status = "done" if wf.status == "done" else "failed"
            error = error or wf.error
        final = wf.final if wf else ""
        checks = run_checks(spec.task, final, workspace, orch.tools.sandbox.python if orch.tools.sandbox.ready() else None)
        routes = wf.routes if wf else []
        steps = wf.steps if wf else []
        plan = [(s.id, s.title, s.short, s.agent, s.instructions, s.depends_on, s.checkpoint) for s in steps]
        plan_hash = hashlib.sha256(json.dumps(plan).encode("utf-8")).hexdigest()[:16] if plan else None
        oom_words = ("out of memory", "cuda error", "vram budget", "doesn't fit", "needs ~")
        oom = rec.runtime_evictions + int(bool(error) and any(w in (error or "").lower() for w in oom_words))
        result = {
            "id": spec.id,
            "index": spec.index,
            "repeat": spec.repeat,
            "task": spec.task.id,
            "suite": spec.task.suite,
            "condition": spec.condition.name,
            "order": spec.order,
            "status": status,
            "success": status == "done" and all(c.ok for c in checks),
            "checks": [c.to_dict() for c in checks],
            "latency_s": round(((wf.finished_at or time.time()) - wf.created_at) if wf else time.time() - t0, 2),
            "plan_s": wf.plan_s if wf else None,
            "plan_hash": plan_hash,
            "steps": len(steps),
            "step_agents": [s.agent for s in steps],
            "step_models": [s.model_id for s in steps],
            "switches": sum(1 for r in routes if r.get("switch_s")),
            "load_s": round(sum(r.get("switch_s") or 0.0 for r in routes), 2),
            "preloaded": sum(1 for r in routes if r.get("preloaded")),
            "evictions": sum(len(r.get("evicted") or []) for r in routes),
            "runtime_evictions": rec.runtime_evictions,
            "oom_events": oom,
            "tokens": sum(s.tokens for s in steps),
            "tool_calls": sum(len(s.tool_calls) for s in steps),
            "peak_vram_gb": round(peak[0], 2) if peak[0] > 0 else None,
            "estimate": (wf.estimate or None) if wf else None,
            "error": error,
            "final": final[:4000],
            "files": sorted(p.relative_to(workspace).as_posix() for p in workspace.rglob("*") if p.is_file()),
            "started_at": t0,
            "on_battery": power["on_battery"],
            "events": rec.events,
            "text_deltas": rec.deltas,
        }
        if not self.config.keep_workspaces and result["success"]:
            shutil.rmtree(workspace, ignore_errors=True)
        return result

    # ---- experiment ---------------------------------------------------------------------------
    def _write(self, meta: dict[str, Any], finished: bool) -> dict[str, Any]:
        names = [c.name for c in self.config.conditions]
        doc = {"meta": {**meta, "finished": finished, "trials_done": len(self.results), "updated_at": time.time()},
               "summary": summarize(self.results, names) if self.results else None, "trials": self.results}
        tmp = self.out / "results.json.tmp"
        tmp.write_text(json.dumps(doc, indent=2, default=str, ensure_ascii=False), encoding="utf-8")
        tmp.replace(self.out / "results.json")
        if doc["summary"]:
            (self.out / "summary.md").write_text(summary_markdown(doc), encoding="utf-8")
        return doc

    async def run(self) -> dict[str, Any]:
        self.out.mkdir(parents=True, exist_ok=True)
        shared = self.engine is not None
        eng = self.engine or self.engine_factory(self.out / "work", EventBus(queue_size=4096))
        if not shared:
            await eng.start()
        self.orch = self._bench_orchestrator(eng)
        try:
            installed = {r.id for r in eng.registry.list() if r.installed}
            for c in self.config.conditions:
                c.validate(installed)
            default_models = {a.id: a.model for a in self.orch.agents.list()}
            meta = {**self._meta(eng), "started_at": time.time()}
            self._write(meta, finished=False)
            await self._emit("started", {"out": str(self.out), "trials": len(self.trials), "meta": meta})
            with (self.out / "trace.jsonl").open("a", encoding="utf-8") as trace:
                for spec in self.trials:
                    if self._stop:
                        break
                    self.current = spec
                    await self._emit("trial.started", {"index": spec.index, "total": len(self.trials), "id": spec.id,
                                                       "task": spec.task.id, "condition": spec.condition.name, "repeat": spec.repeat})
                    result = await self._run_trial(eng, spec, trace, default_models)
                    trace.flush()
                    self.current = None
                    if result["status"] == "stopped":  # abandoned by the user: not a measurement
                        break
                    self.results.append(result)
                    self._write(meta, finished=False)
                    await self._emit("trial.done", {"index": spec.index, "total": len(self.trials), "result": result})
            meta["finished_at"] = time.time()
            doc = self._write(meta, finished=not self._stop)
            await self._emit("finished", {"out": str(self.out), "summary": doc["summary"], "stopped": self._stop})
            return doc
        finally:
            self.current = None
            await self.orch.shutdown()
            for mid in eng.manager.loaded_ids():
                with contextlib.suppress(Exception):
                    await eng.manager.unload(mid)
            self.orch.store.close()
            if not shared:
                await eng.stop()
