"""Reporting helpers: the machine's power state and the Markdown summary of a results document."""

from __future__ import annotations

from typing import Any


def power_state() -> dict[str, Any]:
    """Whether a laptop runs on battery. On battery the GPU is power-limited: on the RTX 5070 Laptop, model loads
    took 6-13 s instead of 2.2-2.9 s on mains power, so runs on battery aren't comparable with runs on mains power."""
    try:
        import psutil

        b = psutil.sensors_battery()
    except Exception:  # noqa: BLE001 - no battery information on this platform
        b = None
    if b is None:
        return {"on_battery": False, "battery_percent": None, "has_battery": False}
    return {"on_battery": not b.power_plugged, "battery_percent": round(b.percent), "has_battery": True}


def _fmt(x: Any, suffix: str = "") -> str:
    return "–" if x is None else f"{x}{suffix}"


def summary_markdown(doc: dict[str, Any]) -> str:
    meta, summary = doc["meta"], doc["summary"]
    hw = meta["hardware"]
    lines = [f"# {meta['name']}", ""]
    if meta.get("description"):
        lines += [meta["description"], ""]
    lines += [
        f"- Hardware: {hw.get('gpu')} ({hw.get('vram_gb')} GB, budget {hw.get('vram_budget_gb')} GB), {hw.get('cpu')}",
        f"- Runtime: {meta.get('runtime')} · models: {', '.join(m['name'] for m in meta['models'].values())}",
        (f"- Tasks: {len(meta['tasks'])} (hash {meta['tasks_hash']}) · repeats: {meta['config']['repeats']} · seed: {meta['config']['seed']}"
         f" · config hash {meta['config_hash']} · commit {meta.get('git_commit')}{' (dirty)' if meta.get('git_dirty') else ''}"),
        f"- Trials: {meta['trials_done']} of {meta['trials_planned']}{'' if meta.get('finished') else ' (unfinished)'}",
        *([(f"- **Warning:** {sum(1 for t in doc['trials'] if t.get('on_battery'))} trial(s) ran on battery power, where model "
           "loads are several times slower; latencies aren't comparable with runs on mains power.")]
          if any(t.get("on_battery") for t in doc["trials"]) else []),
        "",
        "| Condition | Success | 95% CI | p50 latency | p95 latency | Switches | Loading | Peak VRAM | OOM |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for name, s in summary["conditions"].items():
        lo, hi = s["success_ci95"]
        lines.append(f"| {name} | {s['successes']}/{s['trials']} ({s['success_rate'] * 100:.0f}%) | {lo * 100:.0f}–{hi * 100:.0f}% "
                     f"| {_fmt(s['latency_p50_s'], ' s')} | {_fmt(s['latency_p95_s'], ' s')} | {_fmt(s['switches_mean'])} "
                     f"| {_fmt(s['load_s_mean'], ' s')} | {_fmt(s['peak_vram_gb'], ' GB')} | {s['oom_events']} |")
    if summary["comparisons"]:
        lines += ["", "Paired with the first condition (same task and repeat):", "",
                  "| Condition | Pairs | Matching plans | Median Δ latency | Faster / slower | Δ switches | Success only here / only baseline |",
                  "|---|---|---|---|---|---|---|"]
        for c in summary["comparisons"]:
            plans = f"{c['matching_plans']}/{c['plans_compared']}" if c.get("plans_compared") else "–"
            lines.append(f"| {c['condition']} vs {c['baseline']} | {c['pairs']} | {plans} | {_fmt(c['latency_delta_median_s'], ' s')} "
                         f"| {c['faster']} / {c['slower']} | {_fmt(c['switches_delta_mean'])} "
                         f"| {c['success_only_condition']} / {c['success_only_baseline']} |")
    suites = sorted({s for c in summary["conditions"].values() for s in c["by_suite"]})
    if len(suites) > 1:
        lines += ["", "Success rate by suite:", "", "| Condition | " + " | ".join(suites) + " |", "|---" * (len(suites) + 1) + "|"]
        for name, s in summary["conditions"].items():
            cells = [f"{s['by_suite'][x]['success_rate'] * 100:.0f}%" if x in s["by_suite"] else "–" for x in suites]
            lines.append(f"| {name} | " + " | ".join(cells) + " |")
    failed = [t for t in doc["trials"] if not t["success"]]
    if failed:
        lines += ["", "Failed trials:", ""]
        for t in failed:
            why = t["error"] or "; ".join(c["detail"] for c in t["checks"] if not c["ok"])
            lines.append(f"- `{t['id']}` ({t['status']}): {why}")
    return "\n".join(lines) + "\n"
