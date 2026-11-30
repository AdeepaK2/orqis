"""Benchmark tasks: a prompt, the files it starts with, and automatic checks of the result.

Suites are JSON Lines files in ``experiments/benchmarks/<suite>.jsonl``, one task per line::

    {"id": "da-growth-1", "suite": "data_analysis", "prompt": "...",
     "files": {"sales.csv": "month,region,revenue\\n..."},
     "checks": [{"type": "number", "expected": 8.69, "tol": 0.15, "near": "Online"}, ...]}

The files are copied into a fresh workspace folder for every trial, so trials never see
each other's outputs.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from orqis_core.config import REPO_ROOT

BENCH_DIR = REPO_ROOT / "experiments" / "benchmarks"


@dataclass(frozen=True)
class Task:
    id: str
    suite: str
    prompt: str
    files: dict[str, str] = field(default_factory=dict)
    checks: list[dict[str, Any]] = field(default_factory=list)
    tags: list[str] = field(default_factory=list)

    @staticmethod
    def from_dict(d: dict[str, Any], suite: str | None = None) -> Task:
        if not d.get("id") or not d.get("prompt"):
            raise ValueError("A task needs an id and a prompt")
        if not d.get("checks"):
            raise ValueError(f"Task {d['id']} has no checks")
        return Task(id=str(d["id"]), suite=str(d.get("suite") or suite or "default"), prompt=str(d["prompt"]),
                    files={str(k): str(v) for k, v in (d.get("files") or {}).items()},
                    checks=list(d["checks"]), tags=list(d.get("tags") or []))

    def to_dict(self) -> dict[str, Any]:
        return {"id": self.id, "suite": self.suite, "prompt": self.prompt, "files": self.files, "checks": self.checks,
                "tags": self.tags}

    def write_files(self, workspace: Path) -> None:
        workspace.mkdir(parents=True, exist_ok=True)
        for name, content in self.files.items():
            target = (workspace / name).resolve()
            if workspace.resolve() not in target.parents:
                raise ValueError(f"Task {self.id}: file '{name}' would land outside the workspace")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8", newline="\n")


def load_suite(path: Path) -> list[Task]:
    tasks = []
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("//"):
            continue
        try:
            tasks.append(Task.from_dict(json.loads(line), suite=path.stem))
        except (ValueError, TypeError) as e:
            raise ValueError(f"{path.name} line {n}: {e}") from e
    ids = [t.id for t in tasks]
    if len(ids) != len(set(ids)):
        raise ValueError(f"{path.name}: duplicate task ids")
    return tasks


def available_suites(directory: Path = BENCH_DIR) -> list[str]:
    return sorted(p.stem for p in directory.glob("*.jsonl"))


def load_tasks(suites: list[str], directory: Path = BENCH_DIR, only: list[str] | None = None,
               limit: int | None = None) -> list[Task]:
    """Tasks of the named suites (in order), optionally filtered by id and capped per suite."""
    out: list[Task] = []
    for name in suites:
        path = directory / f"{name}.jsonl"
        if not path.is_file():
            raise FileNotFoundError(f"No benchmark suite '{name}' ({path}); available: {', '.join(available_suites(directory)) or 'none'}")
        tasks = [t for t in load_suite(path) if not only or t.id in only]
        out.extend(tasks[:limit] if limit else tasks)
    if only:
        missing = set(only) - {t.id for t in out}
        if missing:
            raise ValueError(f"Unknown task ids: {', '.join(sorted(missing))}")
    return out


def tasks_hash(tasks: list[Task]) -> str:
    blob = json.dumps([t.to_dict() for t in tasks], sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(blob).hexdigest()[:16]
