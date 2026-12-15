"""Summary statistics for benchmark trials: success rates with confidence intervals, latency
percentiles, and paired comparisons between conditions (same task, same repeat)."""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from typing import Any


def percentile(values: list[float], q: float) -> float | None:
    """Linear-interpolated percentile (q in 0..100), like numpy's default."""
    if not values:
        return None
    xs = sorted(values)
    if len(xs) == 1:
        return xs[0]
    k = (len(xs) - 1) * q / 100
    lo, hi = math.floor(k), math.ceil(k)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def wilson(successes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson score interval for a success rate (sensible for small n, unlike the normal approximation)."""
    if n == 0:
        return 0.0, 0.0
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return max(0.0, centre - half), min(1.0, centre + half)


def _r(x: float | None, nd: int = 2) -> float | None:
    return None if x is None else round(x, nd)


def _mean(xs: list[float]) -> float | None:
    return statistics.fmean(xs) if xs else None


def condition_summary(trials: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(trials)
    ok = [t for t in trials if t["success"]]
    lat = [t["latency_s"] for t in trials if t.get("latency_s") is not None and t["status"] == "done"]
    lo, hi = wilson(len(ok), n)
    suites: dict[str, list[bool]] = defaultdict(list)
    for t in trials:
        suites[t["suite"]].append(bool(t["success"]))
    vram = [t["peak_vram_gb"] for t in trials if t.get("peak_vram_gb") is not None]
    return {
        "trials": n,
        "successes": len(ok),
        "success_rate": _r(len(ok) / n if n else 0.0, 3),
        "success_ci95": [_r(lo, 3), _r(hi, 3)],
        "completed": sum(1 for t in trials if t["status"] == "done"),
        "latency_p50_s": _r(percentile(lat, 50), 1),
        "latency_p95_s": _r(percentile(lat, 95), 1),
        "latency_mean_s": _r(_mean(lat), 1),
        "switches_mean": _r(_mean([t["switches"] for t in trials]), 2),
        "load_s_mean": _r(_mean([t["load_s"] for t in trials]), 1),
        "tokens_mean": _r(_mean([t["tokens"] for t in trials]), 0),
        "peak_vram_gb": _r(max(vram) if vram else None, 2),
        "peak_vram_mean_gb": _r(_mean(vram), 2),
        "oom_events": sum(t["oom_events"] for t in trials),
        "timeouts": sum(1 for t in trials if t["status"] == "timeout"),
        "by_suite": {s: {"trials": len(v), "success_rate": _r(sum(v) / len(v), 3)} for s, v in sorted(suites.items())},
    }


def paired(trials: list[dict[str, Any]], baseline: str, other: str) -> dict[str, Any]:
    """Compare ``other`` with ``baseline`` on the trials both ran (same task and repeat)."""
    base = {(t["task"], t["repeat"]): t for t in trials if t["condition"] == baseline}
    pairs = [(base[(t["task"], t["repeat"])], t) for t in trials
             if t["condition"] == other and (t["task"], t["repeat"]) in base]
    both_done = [(b, o) for b, o in pairs if b["status"] == "done" and o["status"] == "done"]
    deltas = [o["latency_s"] - b["latency_s"] for b, o in both_done]
    switch_deltas = [o["switches"] - b["switches"] for b, o in pairs]
    compared_plans = [(b["plan_hash"], o["plan_hash"]) for b, o in pairs if b.get("plan_hash") and o.get("plan_hash")]
    return {
        "baseline": baseline,
        "condition": other,
        "pairs": len(pairs),
        "plans_compared": len(compared_plans),
        "matching_plans": sum(b == o for b, o in compared_plans),
        "latency_delta_median_s": _r(statistics.median(deltas), 1) if deltas else None,
        "latency_delta_mean_s": _r(_mean(deltas), 1),
        "latency_ratio_median": _r(statistics.median([o["latency_s"] / b["latency_s"] for b, o in both_done if b["latency_s"]]), 3)
        if both_done else None,
        "faster": sum(1 for d in deltas if d < 0),
        "slower": sum(1 for d in deltas if d > 0),
        "switches_delta_mean": _r(_mean(switch_deltas), 2),
        "success_delta": sum(int(o["success"]) - int(b["success"]) for b, o in pairs),
        "success_only_baseline": sum(1 for b, o in pairs if b["success"] and not o["success"]),
        "success_only_condition": sum(1 for b, o in pairs if o["success"] and not b["success"]),
    }


def summarize(trials: list[dict[str, Any]], conditions: list[str]) -> dict[str, Any]:
    by = {c: condition_summary([t for t in trials if t["condition"] == c]) for c in conditions}
    comparisons = [paired(trials, conditions[0], c) for c in conditions[1:]]
    return {"conditions": by, "comparisons": comparisons}
