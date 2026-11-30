"""Research Lab: benchmark experiments run on this machine (configs, suites, runs, results, traces, exports)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from orqis_core.bench.service import ExperimentBusy
from orqis_core.engine import Engine
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/experiments", tags=["experiments"])


def engine(request: Request) -> Engine:
    return request.app.state.engine


class ExperimentBody(BaseModel):
    config: str = Field(min_length=1, max_length=100)
    conditions: list[str] | None = None
    suites: list[str] | None = None
    limit: int | None = Field(default=None, ge=0, le=100)  # tasks per suite; 0 = all
    repeats: int | None = Field(default=None, ge=1, le=20)
    seed: int | None = None
    allow_battery: bool = False


def _config(request: Request, body: ExperimentBody):
    try:
        return engine(request).experiments.build_config(body.config, conditions=body.conditions, suites=body.suites,
                                                        limit=body.limit, repeats=body.repeats, seed=body.seed)
    except KeyError as e:
        raise HTTPException(404, f"No experiment config '{body.config}'") from e
    except (ValueError, FileNotFoundError) as e:
        raise HTTPException(400, str(e)) from e


@router.get("/status")
def status(request: Request) -> dict:
    """Whether an experiment is running, its progress, and the machine's power state."""
    return engine(request).experiments.status()


@router.get("/configs")
def configs(request: Request) -> dict:
    return {"configs": engine(request).experiments.configs()}


@router.get("/suites")
def suites(request: Request) -> dict:
    return {"suites": engine(request).experiments.suites()}


@router.post("/preview")
def preview(body: ExperimentBody, request: Request) -> dict:
    """Trial count, time estimate and config hash for a config with the given overrides."""
    return engine(request).experiments.preview(_config(request, body))


@router.post("", status_code=202)
async def start(body: ExperimentBody, request: Request) -> dict:
    """Start an experiment on the app's engine. Chat and agent tasks wait until it finishes or is stopped."""
    cfg = _config(request, body)
    try:
        return await engine(request).experiments.start(cfg, allow_battery=body.allow_battery)
    except ExperimentBusy as e:
        raise HTTPException(409, str(e)) from e


@router.post("/stop")
async def stop(request: Request) -> dict:
    """Stop now: the current trial is abandoned, finished trials are kept."""
    return {"stopped": await engine(request).experiments.stop(now=True)}


@router.get("/runs")
def runs(request: Request) -> dict:
    return {"runs": engine(request).experiments.runs()}


@router.get("/runs/{run_id}")
def run(run_id: str, request: Request) -> dict:
    try:
        return engine(request).experiments.run(run_id)
    except KeyError as e:
        raise HTTPException(404, f"No experiment run '{run_id}'") from e


@router.delete("/runs/{run_id}")
def delete_run(run_id: str, request: Request) -> dict:
    try:
        engine(request).experiments.delete(run_id)
    except KeyError as e:
        raise HTTPException(404, f"No experiment run '{run_id}'") from e
    except ExperimentBusy as e:
        raise HTTPException(409, str(e)) from e
    return {"deleted": run_id}


@router.get("/runs/{run_id}/trace")
def trace(run_id: str, trial: str, request: Request) -> dict:
    """Every recorded event of one trial (routing decisions, model loads and evictions, steps, logs)."""
    try:
        return {"trial": trial, "events": engine(request).experiments.trace(run_id, trial)}
    except KeyError as e:
        raise HTTPException(404, f"No experiment run '{run_id}'") from e


@router.get("/runs/{run_id}/export.csv")
def export_csv(run_id: str, request: Request) -> PlainTextResponse:
    try:
        text = engine(request).experiments.csv(run_id)
    except KeyError as e:
        raise HTTPException(404, f"No experiment run '{run_id}'") from e
    return PlainTextResponse(text, media_type="text/csv",
                             headers={"Content-Disposition": f'attachment; filename="{run_id}.csv"'})


@router.get("/runs/{run_id}/export.json")
def export_json(run_id: str, request: Request) -> JSONResponse:
    try:
        doc = engine(request).experiments.run(run_id)
    except KeyError as e:
        raise HTTPException(404, f"No experiment run '{run_id}'") from e
    return JSONResponse(doc, headers={"Content-Disposition": f'attachment; filename="{run_id}.json"'})
