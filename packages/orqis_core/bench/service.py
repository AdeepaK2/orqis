"""Experiments inside the app: lists configs, suites and past runs, and runs one experiment at a time on the
app's engine (sharing its models and GPU) while chat and agent tasks wait.

Progress is published on the app's event bus:

- ``experiment.started``   {run_id, total, config}
- ``experiment.trial``     {run_id, phase: "started" | "done", index, total, id, task, condition, repeat, result?}
- ``experiment.finished``  {run_id, stopped, summary} or {run_id, error}
"""

from __future__ import annotations

import asyncio
import contextlib
import csv
import io
import json
import logging
import re
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any

from orqis_core.bench.experiment import ABLATION_DIR, ExperimentConfig, schedule
from orqis_core.bench.report import power_state
from orqis_core.bench.tasks import BENCH_DIR, available_suites, load_suite, load_tasks
from orqis_core.config import results_dir

if TYPE_CHECKING:
    from orqis_core.bench.runner import BenchmarkRunner
    from orqis_core.engine import Engine

log = logging.getLogger(__name__)

RESULTS_DIR = results_dir()
SECONDS_PER_TRIAL = 40.0  # rough planning figure on an 8 GB laptop GPU (on mains power)
_RUN_ID = re.compile(r"^[\w.\-]+$")
CSV_FIELDS = ["id", "repeat", "task", "suite", "condition", "order", "status", "success", "latency_s", "plan_s", "steps",
              "switches", "load_s", "preloaded", "evictions", "runtime_evictions", "oom_events", "tokens", "tool_calls",
              "peak_vram_gb", "on_battery", "step_models", "failed_checks", "error"]


class ExperimentBusy(RuntimeError):
    pass


class ExperimentService:
    def __init__(self, engine: Engine, configs_dir: Path = ABLATION_DIR, bench_dir: Path = BENCH_DIR,
                 results_dir: Path = RESULTS_DIR) -> None:
        self.engine = engine
        self.configs_dir = configs_dir
        self.bench_dir = bench_dir
        self.results_dir = results_dir
        self.runner: BenchmarkRunner | None = None
        self._task: asyncio.Task[None] | None = None
        self._progress: dict[str, Any] = {}

    # ---- state -----------------------------------------------------------------------------------
    @property
    def active(self) -> bool:
        return self._task is not None and not self._task.done()

    def status(self) -> dict[str, Any]:
        return {"active": self.active, **(self._progress if self.active else {}), "power": power_state()}

    # ---- catalogue ---------------------------------------------------------------------------------
    def configs(self) -> list[dict[str, Any]]:
        out = []
        for path in sorted(self.configs_dir.glob("*.yaml")):
            try:
                cfg = ExperimentConfig.load(path)
                tasks = load_tasks(cfg.suites, self.bench_dir, cfg.tasks, cfg.limit)
            except (OSError, ValueError) as e:
                out.append({"file": path.stem, "error": str(e)})
                continue
            trials = len(tasks) * len(cfg.conditions) * cfg.repeats
            out.append({"file": path.stem, "name": cfg.name, "description": cfg.description, "suites": cfg.suites,
                        "limit": cfg.limit, "repeats": cfg.repeats, "seed": cfg.seed, "timeout_s": cfg.timeout_s,
                        "conditions": [c.__dict__ for c in cfg.conditions], "tasks": len(tasks), "trials": trials,
                        "estimate_min": round(trials * SECONDS_PER_TRIAL / 60, 1), "hash": cfg.hash()})
        return out

    def suites(self) -> dict[str, list[dict[str, Any]]]:
        out = {}
        for name in available_suites(self.bench_dir):
            out[name] = [{"id": t.id, "prompt": t.prompt, "tags": t.tags, "files": sorted(t.files),
                          "checks": [c.get("type") for c in t.checks]} for t in load_suite(self.bench_dir / f"{name}.jsonl")]
        return out

    # ---- past runs -----------------------------------------------------------------------------------
    def _dir(self, run_id: str) -> Path:
        if not _RUN_ID.match(run_id or ""):
            raise KeyError(run_id)
        path = self.results_dir / run_id
        if not (path / "results.json").is_file():
            raise KeyError(run_id)
        return path

    def runs(self) -> list[dict[str, Any]]:
        out = []
        if not self.results_dir.is_dir():
            return out
        for path in self.results_dir.iterdir():
            f = path / "results.json"
            if not f.is_file():
                continue
            try:
                doc = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            meta, summary = doc.get("meta", {}), doc.get("summary") or {}
            conds = summary.get("conditions") or {}
            out.append({
                "id": path.name, "name": meta.get("name"), "description": meta.get("description"),
                "started_at": meta.get("started_at"), "finished_at": meta.get("finished_at"), "finished": meta.get("finished", False),
                "trials_done": meta.get("trials_done", 0), "trials_planned": meta.get("trials_planned", 0),
                "conditions": list(conds) or [c["name"] for c in (meta.get("config") or {}).get("conditions", [])],
                "success": {k: v.get("success_rate") for k, v in conds.items()},
                "on_battery": any(t.get("on_battery") for t in doc.get("trials", [])),
                "running": self.active and self.runner is not None and self.runner.out == path,
                "gpu": (meta.get("hardware") or {}).get("gpu"),
            })
        return sorted(out, key=lambda r: r.get("started_at") or 0, reverse=True)

    def run(self, run_id: str) -> dict[str, Any]:
        doc = json.loads((self._dir(run_id) / "results.json").read_text(encoding="utf-8"))
        doc["id"] = run_id
        doc["running"] = self.active and self.runner is not None and self.runner.out == self._dir(run_id)
        return doc

    def trace(self, run_id: str, trial: str) -> list[dict[str, Any]]:
        path = self._dir(run_id) / "trace.jsonl"
        if not path.is_file():
            return []
        out = []
        with path.open(encoding="utf-8") as f:
            for line in f:
                if f'"trial": "{trial}"' not in line:
                    continue
                with contextlib.suppress(ValueError):
                    out.append(json.loads(line))
        return out

    def csv(self, run_id: str) -> str:
        doc = self.run(run_id)
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=CSV_FIELDS, extrasaction="ignore", lineterminator="\n")
        w.writeheader()
        for t in doc.get("trials", []):
            w.writerow({**t, "step_models": " > ".join(m or "" for m in t.get("step_models") or []),
                        "failed_checks": "; ".join(c["detail"] for c in t.get("checks", []) if not c["ok"])})
        return buf.getvalue()

    def delete(self, run_id: str) -> None:
        path = self._dir(run_id)
        if self.active and self.runner is not None and self.runner.out == path:
            raise ExperimentBusy("That experiment is still running")
        import shutil

        shutil.rmtree(path)

    # ---- running ---------------------------------------------------------------------------------------
    def build_config(self, file: str, *, conditions: list[str] | None = None, suites: list[str] | None = None,
                     limit: int | None = None, repeats: int | None = None, seed: int | None = None) -> ExperimentConfig:
        if not _RUN_ID.match(file or ""):
            raise KeyError(file)
        path = self.configs_dir / f"{file}.yaml"
        if not path.is_file():
            raise KeyError(file)
        cfg = ExperimentConfig.load(path)
        if conditions is not None:
            unknown = set(conditions) - {c.name for c in cfg.conditions}
            if unknown:
                raise ValueError(f"Unknown conditions: {', '.join(sorted(unknown))}")
            cfg.conditions = [c for c in cfg.conditions if c.name in conditions]
            if not cfg.conditions:
                raise ValueError("Pick at least one condition")
        if suites is not None:
            unknown = set(suites) - set(available_suites(self.bench_dir))
            if unknown:
                raise ValueError(f"Unknown suites: {', '.join(sorted(unknown))}")
            if not suites:
                raise ValueError("Pick at least one suite")
            cfg.suites = suites
        if limit is not None:
            cfg.limit = limit if limit > 0 else None
        if repeats is not None:
            if not 1 <= repeats <= 20:
                raise ValueError("Repeats must be between 1 and 20")
            cfg.repeats = repeats
        if seed is not None:
            cfg.seed = seed
        return cfg

    def preview(self, cfg: ExperimentConfig) -> dict[str, Any]:
        tasks = load_tasks(cfg.suites, self.bench_dir, cfg.tasks, cfg.limit)
        trials = schedule(cfg, tasks)
        return {"trials": len(trials), "tasks": len(tasks), "estimate_min": round(len(trials) * SECONDS_PER_TRIAL / 60, 1),
                "hash": cfg.hash()}

    async def start(self, cfg: ExperimentConfig, allow_battery: bool = False) -> dict[str, Any]:
        from orqis_core.bench.runner import BenchmarkRunner

        eng = self.engine
        if self.active:
            raise ExperimentBusy("An experiment is already running")
        if eng.chat.active is not None or eng.orchestrator.active is not None or eng.images.active is not None or eng.assistant.active:
            raise ExperimentBusy("A chat reply, agent task or image is using the GPU. Wait for it to finish or stop it first.")
        if power_state()["on_battery"] and not allow_battery:
            raise ExperimentBusy("This laptop is on battery: the GPU is power-limited, so model loads are several times slower "
                                 "and latencies wouldn't be comparable. Plug in, or allow running on battery.")
        out = self.results_dir / f"{cfg.name}-{time.strftime('%Y%m%d-%H%M%S')}"
        runner = BenchmarkRunner(cfg, bench_dir=self.bench_dir, out_dir=out, engine=eng, progress=self._on_progress)
        self.runner = runner
        self._progress = {"run_id": out.name, "name": cfg.name, "total": len(runner.trials), "done": 0, "passed": 0,
                          "current": None, "started_at": time.time()}
        self._task = asyncio.get_running_loop().create_task(self._run(runner), name=f"experiment-{out.name}")
        return self.status()

    async def _run(self, runner: BenchmarkRunner) -> None:
        # experiment.finished is published only here, after the runner's cleanup (unloading models takes seconds):
        # a client that re-reads /status on that event must already see the experiment as inactive.
        run_id = runner.out.name
        try:
            doc = await runner.run()
        except asyncio.CancelledError:
            self.engine.bus.publish("experiment.finished", {"run_id": run_id, "stopped": True, "summary": None})
            raise
        except Exception as e:
            log.exception("Experiment failed")
            self.engine.bus.publish("experiment.finished", {"run_id": run_id, "error": str(e)})
        else:
            self.engine.bus.publish("experiment.finished", {"run_id": run_id, "stopped": not doc["meta"]["finished"],
                                                            "summary": doc["summary"]})

    def _on_progress(self, kind: str, d: dict[str, Any]) -> None:
        bus, p = self.engine.bus, self._progress
        if kind == "started":
            bus.publish("experiment.started", {"run_id": p["run_id"], "total": d["trials"], "config": d["meta"]["config"]})
        elif kind == "trial.started":
            p["current"] = {k: d[k] for k in ("id", "task", "condition", "repeat")}
            bus.publish("experiment.trial", {"run_id": p["run_id"], "phase": "started", **d})
        elif kind == "trial.done":
            r = d["result"]
            p["done"] += 1
            p["passed"] += int(r["success"])
            p["current"] = None
            brief = {k: r[k] for k in ("id", "task", "condition", "repeat", "status", "success", "latency_s", "switches")}
            bus.publish("experiment.trial", {"run_id": p["run_id"], "phase": "done", "index": d["index"], "total": d["total"],
                                             "result": brief})

    async def stop(self, now: bool = True) -> bool:
        if not self.active or self.runner is None:
            return False
        self.runner.stop(now=now)
        return True

    async def shutdown(self) -> None:
        if self.active and self.runner is not None and self._task is not None:
            self.runner.stop(now=True)
            try:
                await asyncio.wait_for(asyncio.shield(self._task), timeout=15)
            except (TimeoutError, asyncio.CancelledError):
                self._task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await self._task
