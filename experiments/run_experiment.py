"""Run a benchmark experiment on this machine's GPU.

    .venv\\Scripts\\python experiments\\run_experiment.py --config experiments\\ablation\\routing.yaml
    .venv\\Scripts\\python experiments\\run_experiment.py --config experiments\\ablation\\smoke.yaml --dry-run

Every task runs under every condition (and repeat) as a real multi-agent workflow and is scored by its
automatic checks. Results go to experiments/results/<name>-<timestamp>/ (results.json, trace.jsonl,
summary.md). Close Orqis Studio first: the experiment needs the GPU and the runtime to itself.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

import httpx
from orqis_core.bench.runner import BenchmarkRunner, ExperimentConfig, power_state, schedule, summary_markdown
from orqis_core.bench.tasks import available_suites, load_tasks


def engine_running() -> bool:
    try:
        return httpx.get("http://127.0.0.1:8765/api/health", timeout=1.0).status_code == 200
    except httpx.HTTPError:
        return False


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # check details contain ≈ and ±
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", type=Path, required=True, help="experiment YAML (experiments/ablation/*.yaml)")
    ap.add_argument("--repeats", type=int, help="override the number of repeats")
    ap.add_argument("--limit", type=int, help="at most this many tasks per suite")
    ap.add_argument("--tasks", help="comma-separated task ids to run")
    ap.add_argument("--conditions", help="comma-separated condition names to run")
    ap.add_argument("--out", type=Path, help="results folder (default: experiments/results/<name>-<timestamp>)")
    ap.add_argument("--dry-run", action="store_true", help="list the trials without running anything")
    ap.add_argument("--force", action="store_true", help="run even if the Orqis engine is running")
    ap.add_argument("--allow-battery", action="store_true", help="run even though the laptop is on battery power")
    args = ap.parse_args()

    cfg = ExperimentConfig.load(args.config)
    if args.repeats:
        cfg.repeats = args.repeats
    if args.limit:
        cfg.limit = args.limit
    if args.tasks:
        cfg.tasks = [t.strip() for t in args.tasks.split(",") if t.strip()]
    if args.conditions:
        keep = {c.strip() for c in args.conditions.split(",")}
        cfg.conditions = [c for c in cfg.conditions if c.name in keep]
        if not cfg.conditions:
            print(f"No conditions left; the config has: {', '.join(c.name for c in ExperimentConfig.load(args.config).conditions)}")
            return 2

    if args.dry_run:
        tasks = load_tasks(cfg.suites, only=cfg.tasks, limit=cfg.limit)
        trials = schedule(cfg, tasks)
        print(f"{cfg.name}: {len(tasks)} tasks x {len(cfg.conditions)} conditions x {cfg.repeats} repeats = {len(trials)} trials "
              f"(config hash {cfg.hash()}); suites available: {', '.join(available_suites())}")
        for t in trials:
            print(f"  {t.index + 1:3d}. {t.id}")
        print(f"Expect roughly {len(trials) * 40 / 60:.0f} minutes at ~40 s per trial.")
        return 0

    if engine_running() and not args.force:
        print("The Orqis engine is running (port 8765). Close Orqis Studio first so the experiment has the GPU to itself, "
              "or pass --force.")
        return 2
    if power_state()["on_battery"] and not args.allow_battery:
        print("This laptop is on battery. The GPU is power-limited then (model loads ~3x slower), so latencies wouldn't be "
              "comparable with runs on mains power. Plug in, or pass --allow-battery (trials are marked as on battery).")
        return 2

    started = time.time()

    def progress(kind: str, d: dict) -> None:
        if kind == "started":
            print(f"Writing to {d['out']} · {d['trials']} trials")
        elif kind == "trial.done":
            r = d["result"]
            mark = "ok  " if r["success"] else "FAIL"
            fails = "; ".join(c["detail"] for c in r["checks"] if not c["ok"]) or r.get("error") or ""
            done = d["index"] + 1
            eta = (time.time() - started) / done * (d["total"] - done)
            print(f"[{done:3d}/{d['total']}] {mark} {r['condition']:<22} {r['task']:<20} r{r['repeat']}  "
                  f"{r['latency_s']:6.1f}s  {r['switches']} switch{'es' if r['switches'] != 1 else '  '}  "
                  f"{(r['peak_vram_gb'] or 0):.1f} GB  eta {eta / 60:4.1f} min  {fails[:90]}", flush=True)

    runner = BenchmarkRunner(cfg, out_dir=args.out, progress=progress)
    try:
        doc = asyncio.run(runner.run())
    except KeyboardInterrupt:
        print("Stopped; partial results are in", runner.out)
        return 130
    print()
    print(summary_markdown(doc))
    print(f"Results: {runner.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
