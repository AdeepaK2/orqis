import csv
import io
import itertools
import json
import statistics
from pathlib import Path

import pytest
from orqis_core.bench.checks import check_one, numbers_in, run_checks
from orqis_core.bench.runner import BenchmarkRunner, Condition, ExperimentConfig, schedule
from orqis_core.bench.stats import paired, percentile, summarize, wilson
from orqis_core.bench.suites import REFERENCE_FIXES, build_suites
from orqis_core.bench.tasks import Task, load_suite, load_tasks, tasks_hash
from orqis_core.engine import Engine
from orqis_core.inference.base_provider import ChatChunk
from orqis_core.resources.monitor import ResourceMonitor

from tests.conftest import FakeProvider

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 3000


def task(checks, files=None) -> Task:
    return Task(id="t", suite="s", prompt="p", files=files or {}, checks=checks)


# ---- checks ------------------------------------------------------------------------------------------
def test_numbers_in_handles_commas_signs_and_percent() -> None:
    assert numbers_in("Grew 8.69% to $1,234,567.89; fell −2.5 and -3") == [8.69, 1234567.89, -2.5, -3.0]
    assert numbers_in("v1.2.3 x2") == []  # digits glued to letters (versions, ids) are not quantities


def test_number_check_near_keyword(tmp_path) -> None:
    final = "North grew 3.42% a month. Online grew 8.69% a month."
    ok = check_one({"type": "number", "expected": 8.69, "tol": 0.1, "near": "Online"}, task([]), final, tmp_path)
    wrong = check_one({"type": "number", "expected": 3.42, "tol": 0.1, "near": "Online"}, task([]), final, tmp_path)
    assert ok.ok and not wrong.ok and "saw 8.69" in wrong.detail
    assert check_one({"type": "number", "expected": 1000, "rel_tol": 0.01}, task([]), "about 1,005", tmp_path).ok


def test_contains_any_all_and_sources(tmp_path) -> None:
    (tmp_path / "report.md").write_text("Online leads", encoding="utf-8")
    t = task([])
    assert check_one({"type": "contains", "text": "online"}, t, "ONLINE", tmp_path).ok
    assert check_one({"type": "contains", "any": ["x", "lead"]}, t, "", tmp_path).ok is False
    assert check_one({"type": "contains", "any": ["x", "lead"], "source": "file:report.md"}, t, "", tmp_path).ok
    assert check_one({"type": "contains", "all": ["online", "leads"], "source": "any"}, t, "", tmp_path).ok
    assert not check_one({"type": "contains", "all": ["online", "zzz"], "source": "any"}, t, "", tmp_path).ok


def test_file_exact_unchanged_and_python_checks(tmp_path) -> None:
    t = task([], files={"test_x.py": "assert True\n"})
    t.write_files(tmp_path)
    (tmp_path / "chart.png").write_bytes(PNG)
    (tmp_path / "fake.png").write_text("not an image", encoding="utf-8")
    (tmp_path / "out.txt").write_text("  42\n", encoding="utf-8")
    assert check_one({"type": "file", "path": "chart.png", "kind": "png", "min_bytes": 2000}, t, "", tmp_path).ok
    assert not check_one({"type": "file", "path": "fake.png", "kind": "png"}, t, "", tmp_path).ok
    assert not check_one({"type": "file", "path": "nope.png"}, t, "", tmp_path).ok
    assert check_one({"type": "exact", "path": "out.txt", "expected": "42"}, t, "", tmp_path).ok
    assert check_one({"type": "unchanged", "path": "test_x.py"}, t, "", tmp_path).ok
    (tmp_path / "test_x.py").write_text("pass\n", encoding="utf-8")
    assert not check_one({"type": "unchanged", "path": "test_x.py"}, t, "", tmp_path).ok
    assert check_one({"type": "python", "code": "import os; assert os.path.exists('out.txt')"}, t, "", tmp_path).ok
    bad = check_one({"type": "python", "code": "raise SystemExit('nope')"}, t, "", tmp_path)
    assert not bad.ok and "nope" in bad.detail
    assert not check_one({"type": "mystery"}, t, "", tmp_path).ok


def test_task_files_cannot_escape_the_workspace(tmp_path) -> None:
    with pytest.raises(ValueError, match="outside"):
        task([], files={"../evil.txt": "x"}).write_files(tmp_path / "ws")


# ---- suites: ground truth checked independently ----------------------------------------------------
@pytest.fixture(scope="module")
def suites():
    return {k: [Task.from_dict(t) for t in v] for k, v in build_suites(7).items()}


def by_id(suites, tid):
    return next(t for ts in suites.values() for t in ts if t.id == tid)


def rows(t: Task, name: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(t.files[name])))


def test_suites_are_deterministic_and_seeded() -> None:
    a, b, c = build_suites(7), build_suites(7), build_suites(8)
    assert a == b and a != c
    assert {k: len(v) for k, v in a.items()} == {"data_analysis": 5, "doc_qa": 4, "code_fix": 3}


def test_committed_suites_match_the_generator() -> None:
    root = Path(__file__).parents[1] / "experiments" / "benchmarks"
    for suite, tasks in build_suites(7).items():
        assert [t.to_dict() for t in load_suite(root / f"{suite}.jsonl")] == [Task.from_dict(t).to_dict() for t in tasks]


def test_growth_ground_truth(suites, tmp_path) -> None:
    t = by_id(suites, "da-growth")
    series: dict[str, list[float]] = {}
    for r in sorted(rows(t, "sales.csv"), key=lambda r: r["month"]):
        series.setdefault(r["region"], []).append(float(r["revenue"]))
    avg = {k: 100 * statistics.fmean(b / a - 1 for a, b in itertools.pairwise(v)) for k, v in series.items()}
    best = max(avg, key=avg.get)
    t.write_files(tmp_path)
    (tmp_path / "trend.png").write_bytes(PNG)
    answer = "\n".join(f"- {k}: {v:.2f}%" for k, v in sorted(avg.items())) + f"\n{best} grew fastest."
    assert all(c.ok for c in run_checks(t, answer, tmp_path))
    wrong = min(avg, key=avg.get)
    assert not all(c.ok for c in run_checks(t, f"{wrong} grew fastest at {avg[wrong]:.2f}%", tmp_path))


def test_totals_ground_truth(suites, tmp_path) -> None:
    t = by_id(suites, "da-totals")
    totals: dict[str, float] = {}
    for r in rows(t, "orders.csv"):
        totals[r["product"]] = totals.get(r["product"], 0.0) + int(r["quantity"]) * float(r["unit_price"])
    ranked = sorted(totals.items(), key=lambda kv: -kv[1])
    t.write_files(tmp_path)
    (tmp_path / "product_totals.csv").write_text("product,revenue\n" + "".join(f"{p},{v:.2f}\n" for p, v in ranked), encoding="utf-8")
    top, value = ranked[0]
    assert all(c.ok for c in run_checks(t, f"{top} earned the most: ${value:,.2f}", tmp_path))
    (tmp_path / "product_totals.csv").write_text("product,revenue\n" + "".join(f"{p},{v:.2f}\n" for p, v in reversed(ranked)), encoding="utf-8")
    assert not all(c.ok for c in run_checks(t, f"{top} earned the most: ${value:,.2f}", tmp_path))


def test_missing_values_ground_truth(suites, tmp_path) -> None:
    t = by_id(suites, "da-missing")
    data = rows(t, "customers.csv")
    n_rows = sum(any(v == "" for v in r.values()) for r in data)
    per_col = {c: sum(r[c] == "" for r in data) for c in data[0]}
    worst = max(per_col, key=per_col.get)
    answer = f"{n_rows} rows have at least one missing value. The {worst} column has the most: {per_col[worst]} missing."
    assert all(c.ok for c in run_checks(t, answer, tmp_path))


def test_correlation_ground_truth(suites, tmp_path) -> None:
    t = by_id(suites, "da-corr")
    data = rows(t, "marketing.csv")
    sales = [float(r["sales"]) for r in data]
    r_spend = statistics.correlation([float(r["ad_spend"]) for r in data], sales)
    r_visits = statistics.correlation([float(r["visits"]) for r in data], sales)
    stronger = "ad_spend" if abs(r_spend) > abs(r_visits) else "visits"
    answer = f"ad_spend vs sales: r = {r_spend:.2f}; visits vs sales: r = {r_visits:.2f}. {stronger} is more strongly related."
    assert all(c.ok for c in run_checks(t, answer, tmp_path))


def test_median_ground_truth(suites, tmp_path) -> None:
    t = by_id(suites, "da-median")
    by_month: dict[str, list[float]] = {}
    for r in rows(t, "orders_2025.csv"):
        by_month.setdefault(r["date"][:7], []).append(float(r["value"]))
    med = {m: statistics.median(v) for m, v in by_month.items()}
    best = max(med, key=med.get)
    assert all(c.ok for c in run_checks(t, f"{best} had the highest median order value: {med[best]:.2f}", tmp_path))


def test_doc_tasks_answerable_from_the_handbook(suites, tmp_path) -> None:
    doc = by_id(suites, "doc-leave").files["handbook.md"]
    for t in suites["doc_qa"]:
        for c in t.checks:  # every expected answer literally appears in (or follows from) the document
            if c["type"] == "contains" and "text" in c:
                assert c["text"] in doc
    leave = by_id(suites, "doc-leave")
    assert f"| 6–9 | {leave.checks[0]['expected']} |" in doc


@pytest.mark.parametrize("tid", ["cf-moving-average", "cf-median", "cf-word-count"])
def test_code_fix_fails_buggy_and_passes_reference(suites, tmp_path, tid) -> None:
    t = by_id(suites, tid)
    t.write_files(tmp_path)
    assert not run_checks(t, "", tmp_path)[0].ok
    for name, content in REFERENCE_FIXES[tid].items():
        (tmp_path / name).write_text(content, encoding="utf-8")
    assert all(c.ok for c in run_checks(t, "", tmp_path))


# ---- statistics --------------------------------------------------------------------------------------
def test_percentile_and_wilson() -> None:
    assert percentile([], 50) is None
    assert percentile([5.0], 95) == 5.0
    assert percentile([1, 2, 3, 4], 50) == 2.5
    assert percentile(list(range(1, 101)), 95) == pytest.approx(95.05)
    lo, hi = wilson(8, 10)
    assert 0.49 < lo < 0.5 and 0.94 < hi < 0.95
    assert wilson(0, 0) == (0.0, 0.0) and wilson(10, 10)[1] == 1.0


def _trial(cond, task_id, rep, latency, ok=True, switches=1, status="done"):
    return {"condition": cond, "task": task_id, "repeat": rep, "suite": "s", "latency_s": latency, "success": ok, "status": status,
            "switches": switches, "load_s": 2.5 * switches, "tokens": 100, "peak_vram_gb": 5.0, "oom_events": 0}


def test_summary_and_paired_comparison() -> None:
    trials = [_trial("base", "a", 1, 40, switches=3), _trial("new", "a", 1, 36, switches=1),
              _trial("base", "b", 1, 30, switches=3), _trial("new", "b", 1, 31, ok=False, switches=0),
              _trial("base", "c", 1, 50, ok=False, status="timeout"), _trial("new", "c", 1, 45)]
    s = summarize(trials, ["base", "new"])
    base = s["conditions"]["base"]
    assert base["trials"] == 3 and base["successes"] == 2 and base["completed"] == 2 and base["timeouts"] == 1
    assert base["latency_p50_s"] == 35.0  # timeouts aren't latencies
    cmp = s["comparisons"][0]
    assert cmp["pairs"] == 3 and cmp["latency_delta_median_s"] == -1.5 and (cmp["faster"], cmp["slower"]) == (1, 1)
    assert cmp["success_only_condition"] == 1 and cmp["success_only_baseline"] == 1
    assert paired(trials, "base", "missing")["pairs"] == 0


# ---- configuration and scheduling ------------------------------------------------------------------------
def test_config_validation_and_hash() -> None:
    raw = {"name": "x", "suites": ["doc_qa"], "conditions": [{"name": "a"}, {"name": "b", "router": "adaptive"}]}
    cfg = ExperimentConfig.from_dict(raw)
    assert cfg.hash() == ExperimentConfig.from_dict(raw).hash()
    assert cfg.hash() != ExperimentConfig.from_dict({**raw, "seed": 3}).hash()
    for bad, msg in [({**raw, "conditions": []}, "at least one condition"),
                     ({**raw, "conditions": [{"name": "a"}, {"name": "a"}]}, "unique"),
                     ({**raw, "conditions": [{"name": "a", "router": "magic"}]}, "router"),
                     ({**raw, "conditions": [{"name": "a", "residency_policy": "fifo"}]}, "residency_policy"),
                     ({**raw, "colour": "red"}, "Unknown experiment settings"),
                     ({**raw, "repeats": 0}, "repeats")]:
        with pytest.raises(ValueError, match=msg):
            ExperimentConfig.from_dict(bad)
    with pytest.raises(ValueError, match="isn't installed"):
        Condition("c", force_model="huge").validate({"small"})


def test_schedule_covers_everything_in_seeded_order() -> None:
    tasks = [task([{"type": "contains", "text": "x"}]), Task("u", "s", "p", checks=[{"type": "contains", "text": "x"}])]
    cfg = ExperimentConfig(name="x", suites=["s"], repeats=3, seed=5, conditions=[Condition("a"), Condition("b"), Condition("c")])
    plan = schedule(cfg, tasks)
    assert len(plan) == 18 and len({p.id for p in plan}) == 18
    assert [p.id for p in plan] == [p.id for p in schedule(cfg, tasks)]
    orders = {tuple(p.condition.name for p in plan[i:i + 3]) for i in range(0, 18, 3)}
    assert len(orders) > 1  # conditions don't always run in the same order


def test_load_tasks_filters(tmp_path) -> None:
    (tmp_path / "mini.jsonl").write_text(
        "".join(json.dumps({"id": f"m{i}", "prompt": "p", "checks": [{"type": "contains", "text": "x"}]}) + "\n" for i in range(3)),
        encoding="utf-8")
    assert [t.id for t in load_tasks(["mini"], tmp_path)] == ["m0", "m1", "m2"]
    assert [t.id for t in load_tasks(["mini"], tmp_path, limit=2)] == ["m0", "m1"]
    assert [t.id for t in load_tasks(["mini"], tmp_path, only=["m2"])] == ["m2"]
    assert tasks_hash(load_tasks(["mini"], tmp_path)) != tasks_hash(load_tasks(["mini"], tmp_path, limit=2))
    with pytest.raises(FileNotFoundError, match="available: mini"):
        load_tasks(["nope"], tmp_path)
    with pytest.raises(ValueError, match="Unknown task ids"):
        load_tasks(["mini"], tmp_path, only=["zz"])


# ---- end to end with a scripted model ----------------------------------------------------------------
PLAN = {"title": "Answer", "steps": [{"id": "a", "title": "Answer", "short": "Answer", "agent": "writing",
                                      "instructions": "Answer the question", "depends_on": [], "checkpoint": True}]}


@pytest.fixture
def bench(tmp_path, hw_config, fake_gpu, models_config, model_dir):
    (tmp_path / "suites").mkdir()
    (tmp_path / "suites" / "mini.jsonl").write_text(
        json.dumps({"id": "q1", "prompt": "What is six times seven?", "files": {"note.txt": "hi"},
                    "checks": [{"type": "number", "expected": 42}]}) + "\n", encoding="utf-8")
    provider = FakeProvider()

    def factory(work, bus) -> Engine:
        return Engine.create(bus, monitor=ResourceMonitor(hw_config, gpu=fake_gpu), provider=provider, directory=model_dir,
                             models_config=models_config, data=work / "data")

    return tmp_path, provider, factory


def _runner(tmp_path, factory, **cfg) -> BenchmarkRunner:
    config = ExperimentConfig.from_dict({"name": "mini", "suites": ["mini"], "seed": 2, **cfg,
                                         "conditions": [{"name": "static"}, {"name": "adaptive", "router": "adaptive",
                                                                             "residency_policy": "workflow"}]})
    return BenchmarkRunner(config, bench_dir=tmp_path / "suites", out_dir=tmp_path / "out", engine_factory=factory)


async def test_runner_end_to_end(bench) -> None:
    tmp_path, provider, factory = bench
    answers = [[ChatChunk(content="Six times seven is 42.")], [ChatChunk(content="I think it is 40.")]]
    provider.script = [[ChatChunk(content=json.dumps(PLAN))], answers[0], [ChatChunk(content=json.dumps(PLAN))], answers[1]]
    seen = []
    runner = _runner(tmp_path, factory)
    runner.progress = lambda kind, d: seen.append(kind)
    doc = await runner.run()

    first, second = runner.trials[0].condition.name, runner.trials[1].condition.name
    by = {t["condition"]: t for t in doc["trials"]}
    assert by[first]["success"] and not by[second]["success"]
    assert by[second]["checks"][0]["detail"].startswith("expected 42")
    assert by[first]["status"] == "done" and by[first]["steps"] == 1 and by[first]["switches"] >= 0
    assert seen == ["started", "trial.started", "trial.done", "trial.started", "trial.done", "finished"]

    out = tmp_path / "out"
    saved = json.loads((out / "results.json").read_text(encoding="utf-8"))
    assert saved["meta"]["finished"] and saved["meta"]["trials_done"] == 2
    assert saved["meta"]["config_hash"] == runner.config.hash() and saved["meta"]["tasks"] == ["q1"]
    assert saved["summary"]["conditions"][first]["success_rate"] == 1.0
    assert saved["summary"]["comparisons"][0]["pairs"] == 1
    trace = [json.loads(line) for line in (out / "trace.jsonl").read_text(encoding="utf-8").splitlines()]
    assert {e["trial"] for e in trace} == {t["id"] for t in doc["trials"]}
    assert any(e["type"] == "route.decided" for e in trace) and not any(e["type"] == "step.delta" for e in trace)
    md = (out / "summary.md").read_text(encoding="utf-8")
    assert "| Condition | Success |" in md and "Failed trials" in md
    # Successful workspaces are cleaned up; failed ones are kept for inspection.
    assert not (out / "work" / by[first]["id"]).exists() and (out / "work" / by[second]["id"] / "note.txt").exists()


async def test_trials_are_isolated_and_auto_approved(bench) -> None:
    tmp_path, provider, factory = bench
    provider.script = [[ChatChunk(content=json.dumps(PLAN))], [ChatChunk(content="42")]] * 2
    runner = _runner(tmp_path, factory)
    doc = await runner.run()
    assert all(t["success"] for t in doc["trials"])  # the checkpoint didn't wait for a human
    # Each trial started cold: the planner's model was loaded again for the second trial.
    loads = [c for c in provider.calls if c.startswith("load:")]
    assert len(loads) >= 2


async def test_lookahead_ablation_uses_distinct_horizons_and_matching_plans(bench) -> None:
    tmp_path, provider, factory = bench
    plan = {"title": "Answer", "steps": [*PLAN["steps"], {**PLAN["steps"][0], "id": "b", "depends_on": ["a"]}]}
    provider.script = [[ChatChunk(content=json.dumps(plan))], [ChatChunk(content="draft")], [ChatChunk(content="42")]] * 2
    config = ExperimentConfig.from_dict({
        "name": "lookahead", "suites": ["mini"], "reorder_steps": False, "reset_routing_stats": True,
        "conditions": [{"name": "greedy", "router": "greedy"}, {"name": "lookahead", "router": "adaptive"}],
    })
    out = tmp_path / "out"
    runner = BenchmarkRunner(config, bench_dir=tmp_path / "suites", out_dir=out, engine_factory=factory)
    doc = await runner.run()

    assert all(t["success"] for t in doc["trials"])
    comparison = doc["summary"]["comparisons"][0]
    assert comparison["matching_plans"] == comparison["plans_compared"] == 1
    assert not (out / "work" / "data" / "routing_stats.json").exists()
    trial_conditions = {t["id"]: t["condition"] for t in doc["trials"]}
    events = [json.loads(line) for line in (out / "trace.jsonl").read_text(encoding="utf-8").splitlines()]
    horizons = {trial_conditions[e["trial"]]: len(e["data"]["plan"]["steps"])
                for e in events if e["type"] == "route.decided" and e["data"]["step_id"] == "s1"}
    assert horizons == {"greedy": 1, "lookahead": 2}


async def test_trial_timeout_is_recorded(bench) -> None:
    tmp_path, provider, factory = bench
    provider.delay = 0.3  # the step's reply streams slowly (no script left after the plan)
    provider.script = [[ChatChunk(content=json.dumps(PLAN))]]
    runner = _runner(tmp_path, factory, timeout_s=0.4)
    runner.config.conditions = [runner.trials[0].condition]
    runner.trials = runner.trials[:1]
    doc = await runner.run()
    t = doc["trials"][0]
    assert t["status"] == "timeout" and not t["success"]
    assert doc["summary"]["conditions"][t["condition"]]["timeouts"] == 1


def test_power_state_shape() -> None:
    from orqis_core.bench.runner import power_state

    p = power_state()
    assert set(p) == {"on_battery", "battery_percent", "has_battery"} and isinstance(p["on_battery"], bool)
