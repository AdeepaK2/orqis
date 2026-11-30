import json
import time

import pytest
import yaml
from fastapi.testclient import TestClient
from orqis_core.bench import service as service_mod
from orqis_core.engine import Engine
from orqis_core.inference.base_provider import ChatChunk
from orqis_core.resources.monitor import ResourceMonitor

from apps.api.main import create_app
from tests.conftest import FakeProvider

H = {"X-Orqis-Client": "test"}
PLAN = {"title": "Answer", "steps": [{"id": "a", "title": "Answer", "short": "Answer", "agent": "writing",
                                      "instructions": "Answer", "depends_on": [], "checkpoint": False}]}


@pytest.fixture
def lab(hw_config, fake_gpu, models_config, model_dir, tmp_path, monkeypatch):
    monkeypatch.setattr(service_mod, "power_state", lambda: {"on_battery": False, "battery_percent": None, "has_battery": False})
    bench, configs, results = tmp_path / "bench", tmp_path / "configs", tmp_path / "results"
    for d in (bench, configs, results):
        d.mkdir()
    task = {"id": "q1", "prompt": "Six times seven?", "files": {"n.txt": "x"}, "checks": [{"type": "number", "expected": 42}]}
    (bench / "mini.jsonl").write_text(json.dumps(task) + "\n" + json.dumps({**task, "id": "q2"}) + "\n", encoding="utf-8")
    (configs / "ab.yaml").write_text(yaml.safe_dump({
        "name": "ab", "description": "test", "suites": ["mini"], "repeats": 1, "seed": 3,
        "conditions": [{"name": "static"}, {"name": "adaptive", "router": "adaptive", "residency_policy": "workflow"}]}), encoding="utf-8")
    provider = FakeProvider(words=("The answer is 42.",))

    def factory() -> Engine:
        eng = Engine.create(monitor=ResourceMonitor(hw_config, gpu=fake_gpu), provider=provider, directory=model_dir,
                            models_config=models_config, data=tmp_path / "data")
        eng.experiments.configs_dir, eng.experiments.bench_dir, eng.experiments.results_dir = configs, bench, results
        return eng

    # Every model call that isn't the planner falls through to the scripted words; the planner always gets the plan.
    original = provider.chat_stream

    async def chat_stream(model_id, messages, params):
        if params.json_schema is not None:
            yield ChatChunk(content=json.dumps(PLAN))
            yield ChatChunk(done=True, finish_reason="stop", stats={})
            return
        async for c in original(model_id, messages, params):
            yield c

    provider.chat_stream = chat_stream
    with TestClient(create_app(engine_factory=factory)) as c:
        yield c, provider, results


def _wait_idle(c: TestClient, timeout: float = 15.0) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = c.get("/api/experiments/status").json()
        if not s["active"]:
            return s
        time.sleep(0.05)
    raise AssertionError("experiment didn't finish")


def test_catalogue(lab) -> None:
    c, _, _ = lab
    cfg = c.get("/api/experiments/configs").json()["configs"]
    assert [x["file"] for x in cfg] == ["ab"] and cfg[0]["trials"] == 4 and cfg[0]["tasks"] == 2
    assert [x["name"] for x in cfg[0]["conditions"]] == ["static", "adaptive"]
    suites = c.get("/api/experiments/suites").json()["suites"]
    assert [t["id"] for t in suites["mini"]] == ["q1", "q2"] and suites["mini"][0]["checks"] == ["number"]
    p = c.post("/api/experiments/preview", json={"config": "ab", "conditions": ["static"], "repeats": 3, "limit": 1}, headers=H).json()
    assert p["trials"] == 3 and p["tasks"] == 1
    assert c.post("/api/experiments/preview", json={"config": "nope"}, headers=H).status_code == 404
    assert c.post("/api/experiments/preview", json={"config": "ab", "conditions": ["x"]}, headers=H).status_code == 400
    assert c.post("/api/experiments/preview", json={"config": "../ab"}, headers=H).status_code == 404


def test_run_results_trace_exports_and_delete(lab) -> None:
    c, _, results = lab
    with c.websocket_connect("/ws", headers={"origin": "http://localhost:5173"}) as ws:
        r = c.post("/api/experiments", json={"config": "ab"}, headers=H)
        assert r.status_code == 202 and r.json()["active"] and r.json()["total"] == 4
        kinds = []
        while "experiment.finished" not in kinds:
            e = ws.receive_json()
            if e["type"].startswith("experiment."):
                kinds.append(e["type"])
        # A client that re-reads the status on "finished" must see it inactive (the runner's cleanup is already done).
        assert not c.get("/api/experiments/status").json()["active"]
    assert kinds[0] == "experiment.started" and kinds.count("experiment.trial") == 8  # started + done per trial

    runs = c.get("/api/experiments/runs").json()["runs"]
    assert len(runs) == 1 and runs[0]["finished"] and runs[0]["trials_done"] == 4
    assert runs[0]["success"] == {"static": 1.0, "adaptive": 1.0}
    run_id = runs[0]["id"]
    doc = c.get(f"/api/experiments/runs/{run_id}").json()
    assert len(doc["trials"]) == 4 and doc["summary"]["comparisons"][0]["pairs"] == 2 and not doc["running"]
    trial = doc["trials"][0]["id"]
    events = c.get(f"/api/experiments/runs/{run_id}/trace", params={"trial": trial}).json()["events"]
    assert events and all(e["trial"] == trial for e in events) and any(e["type"] == "route.decided" for e in events)
    assert any(e["type"].startswith("model.") for e in events)  # model loads come from the shared manager

    csv_text = c.get(f"/api/experiments/runs/{run_id}/export.csv").text
    assert csv_text.splitlines()[0].startswith("id,repeat,task,suite,condition") and len(csv_text.splitlines()) == 5
    assert c.get(f"/api/experiments/runs/{run_id}/export.json").json()["meta"]["name"] == "ab"
    assert c.get("/api/experiments/runs/..%2Fx").status_code == 404

    # The experiment's tasks didn't land in the app's History.
    assert c.get("/api/conversations").json()["conversations"] == []
    assert c.delete(f"/api/experiments/runs/{run_id}", headers=H).json() == {"deleted": run_id}
    assert c.get("/api/experiments/runs").json()["runs"] == [] and not any(results.iterdir())


def test_gpu_is_reserved_while_an_experiment_runs(lab) -> None:
    c, provider, _ = lab
    provider.delay = 0.05
    provider.words = ("The ",) * 30 + ("answer is 42.",)
    assert c.post("/api/experiments", json={"config": "ab", "limit": 1}, headers=H).status_code == 202
    assert c.post("/api/experiments", json={"config": "ab"}, headers=H).status_code == 409
    assert c.post("/api/runs", json={"prompt": "hello"}, headers=H).status_code == 409
    assert c.post("/api/chat", json={"text": "hello"}, headers=H).status_code == 409
    assert c.post("/api/models/small/load", headers=H).status_code == 409
    status = c.get("/api/experiments/status").json()
    assert status["active"] and status["total"] == 2 and status["name"] == "ab"
    assert c.post("/api/experiments/stop", headers=H).json() == {"stopped": True}
    _wait_idle(c)
    run = c.get("/api/experiments/runs").json()["runs"][0]
    assert not run["finished"] and run["trials_done"] < 2  # stopped early; the abandoned trial isn't recorded
    assert c.post("/api/experiments/stop", headers=H).json() == {"stopped": False}


def test_battery_guard(lab, monkeypatch) -> None:
    c, _, _ = lab
    monkeypatch.setattr(service_mod, "power_state", lambda: {"on_battery": True, "battery_percent": 50, "has_battery": True})
    r = c.post("/api/experiments", json={"config": "ab"}, headers=H)
    assert r.status_code == 409 and "battery" in r.json()["detail"]
    assert c.get("/api/experiments/status").json()["power"]["on_battery"]
    assert c.post("/api/experiments", json={"config": "ab", "allow_battery": True}, headers=H).status_code == 202
    _wait_idle(c)
