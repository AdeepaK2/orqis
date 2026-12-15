"""Experiment configuration: conditions (orchestration setups), suites, repeats and the trial schedule."""

from __future__ import annotations

import hashlib
import json
import random
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from orqis_core.bench.tasks import Task
from orqis_core.config import REPO_ROOT
from orqis_core.resources.residency_policy import POLICIES

ABLATION_DIR = REPO_ROOT / "experiments" / "ablation"
ROUTERS = ("static", "greedy", "adaptive")


@dataclass
class Condition:
    name: str
    router: str = "static"
    residency_policy: str = "lru"
    preload: bool = False
    allow_downgrade: bool = False
    force_model: str | None = None  # run every agent (and the planner) on this model

    def validate(self, installed: set[str] | None = None) -> None:
        if self.router not in ROUTERS:
            raise ValueError(f"Condition {self.name}: router must be one of {', '.join(ROUTERS)}")
        if self.residency_policy not in POLICIES:
            raise ValueError(f"Condition {self.name}: residency_policy must be one of {', '.join(sorted(POLICIES))}")
        if self.force_model and installed is not None and self.force_model not in installed:
            raise ValueError(f"Condition {self.name}: model '{self.force_model}' isn't installed")


@dataclass
class ExperimentConfig:
    name: str
    conditions: list[Condition]
    suites: list[str]
    description: str = ""
    tasks: list[str] | None = None   # only these task ids
    limit: int | None = None         # at most this many tasks per suite
    repeats: int = 1
    seed: int = 0
    sampling_seed: bool = True       # pass a seed to the models (repeat r uses seed + r)
    timeout_s: float = 600.0
    cold_start: bool = True          # unload every model before each trial
    keep_workspaces: bool = False
    reorder_steps: bool = True       # allow the adaptive router to prioritize ready steps by model
    reset_routing_stats: bool = False  # start each trial with profile defaults and no learned observations

    @staticmethod
    def from_dict(d: dict[str, Any]) -> ExperimentConfig:
        conds = [Condition(**c) for c in d.get("conditions") or []]
        if not conds:
            raise ValueError("An experiment needs at least one condition")
        names = [c.name for c in conds]
        if len(names) != len(set(names)):
            raise ValueError("Condition names must be unique")
        for c in conds:
            c.validate()
        known = {k for k in ExperimentConfig.__dataclass_fields__ if k != "conditions"}
        unknown = set(d) - known - {"conditions"}
        if unknown:
            raise ValueError(f"Unknown experiment settings: {', '.join(sorted(unknown))}")
        cfg = ExperimentConfig(conditions=conds, **{k: v for k, v in d.items() if k in known})
        if not cfg.suites:
            raise ValueError("An experiment needs at least one suite")
        if cfg.repeats < 1:
            raise ValueError("repeats must be at least 1")
        return cfg

    @staticmethod
    def load(path: Path) -> ExperimentConfig:
        import yaml

        return ExperimentConfig.from_dict(yaml.safe_load(path.read_text(encoding="utf-8")) or {})

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def hash(self) -> str:
        blob = json.dumps(self.to_dict(), sort_keys=True).encode()
        return hashlib.sha256(blob).hexdigest()[:16]


@dataclass
class TrialSpec:
    index: int
    repeat: int
    task: Task
    condition: Condition
    order: int  # position of this condition within its (repeat, task) block

    @property
    def id(self) -> str:
        return f"r{self.repeat}-{self.task.id}-{self.condition.name}"


def schedule(config: ExperimentConfig, tasks: list[Task]) -> list[TrialSpec]:
    """Every (repeat, task) block runs all conditions, in an order shuffled by the seed."""
    rng = random.Random(config.seed)
    out: list[TrialSpec] = []
    for r in range(1, config.repeats + 1):
        for task in tasks:
            order = list(config.conditions)
            rng.shuffle(order)
            for k, cond in enumerate(order):
                out.append(TrialSpec(len(out), r, task, cond, k))
    return out
