"""Automatic checks of a trial's outcome: the final answer and the files in its workspace.

Check types (each a dict in the task's ``checks`` list):

- ``contains``  ``{"text": "Online"}`` or ``{"any": [...]}`` / ``{"all": [...]}``; case-insensitive.
- ``number``    ``{"expected": 8.69, "tol": 0.1}`` passes if any number in the source is within ``tol``
                (absolute; ``rel_tol`` for relative). ``near: "Online"`` only looks at the text right after
                each mention of that word, so a correct value for the wrong item doesn't count.
- ``file``      ``{"path": "chart.png", "kind": "png"}`` the file exists (and has the right signature).
- ``exact``     ``{"path": "out.txt", "expected": "..."}`` file content equals ``expected`` (whitespace-trimmed).
- ``python``    ``{"code": "..."}`` runs the code with the workspace as working directory; exit code 0 passes.
- ``unchanged`` ``{"path": "test_x.py"}`` the file still has the content the task started with.

``source`` (for contains/number) is ``"final"`` (default), ``"file:<name>"`` or ``"any"`` (final answer plus
every text file in the workspace).
"""

from __future__ import annotations

import re
import subprocess
import sys
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from orqis_core.bench.tasks import Task

_NUMBER = re.compile(r"(?<![\w.])[-−]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.])[-−]?\d+(?:\.\d+)?")
TEXT_SUFFIXES = {".md", ".txt", ".csv", ".tsv", ".json", ".py", ".html"}
SIGNATURES = {"png": b"\x89PNG\r\n\x1a\n", "jpg": b"\xff\xd8\xff", "pdf": b"%PDF"}
NEAR_WINDOW = 120


@dataclass
class CheckResult:
    type: str
    ok: bool
    detail: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def numbers_in(text: str) -> list[float]:
    out = []
    for m in _NUMBER.finditer(text):
        raw = m.group(0).replace(",", "").replace("−", "-")
        try:
            out.append(float(raw))
        except ValueError:
            continue
    return out


def _source_text(source: str, final: str, workspace: Path) -> str:
    if source == "final":
        return final
    if source.startswith("file:"):
        path = workspace / source[5:]
        return path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
    if source == "any":
        parts = [final]
        for p in sorted(workspace.rglob("*")):
            if p.is_file() and p.suffix.lower() in TEXT_SUFFIXES and p.stat().st_size < 1_000_000:
                parts.append(p.read_text(encoding="utf-8", errors="replace"))
        return "\n".join(parts)
    raise ValueError(f"Unknown check source '{source}'")


def _windows(text: str, near: str) -> list[str]:
    low, key = text.lower(), near.lower()
    out, i = [], low.find(key)
    while i >= 0:
        out.append(text[i + len(key): i + len(key) + NEAR_WINDOW])
        i = low.find(key, i + 1)
    return out


def check_one(check: dict[str, Any], task: Task, final: str, workspace: Path, python: Path | None = None,
              timeout_s: float = 60.0) -> CheckResult:
    kind = str(check.get("type", ""))
    try:
        if kind == "contains":
            text = _source_text(check.get("source", "final"), final, workspace).lower()
            if "text" in check:
                want, mode = [check["text"]], "all"
            else:
                mode = "all" if "all" in check else "any"
                want = list(check.get(mode) or [])
            hits = [w for w in want if str(w).lower() in text]
            ok = bool(hits) if mode == "any" else len(hits) == len(want)
            return CheckResult(kind, ok, f"found {hits}" if ok else f"missing {[w for w in want if w not in hits] if mode == 'all' else want}")

        if kind == "number":
            text = _source_text(check.get("source", "final"), final, workspace)
            expected = float(check["expected"])
            tol = float(check.get("tol", 0.0))
            if "rel_tol" in check:
                tol = max(tol, abs(expected) * float(check["rel_tol"]))
            near = check.get("near")
            pool = [n for w in _windows(text, near) for n in numbers_in(w)] if near else numbers_in(text)
            close = [n for n in pool if abs(n - expected) <= tol + 1e-9]
            where = f" after '{near}'" if near else ""
            if close:
                return CheckResult(kind, True, f"{close[0]:g}{where} ≈ {expected:g}")
            seen = ", ".join(f"{n:g}" for n in pool[:6]) or "no numbers"
            return CheckResult(kind, False, f"expected {expected:g} ± {tol:g}{where}; saw {seen}")

        if kind == "file":
            path = workspace / check["path"]
            if not path.is_file():
                return CheckResult(kind, False, f"{check['path']} wasn't created")
            sig = SIGNATURES.get(str(check.get("kind", "")).lower())
            if sig and path.read_bytes()[: len(sig)] != sig:
                return CheckResult(kind, False, f"{check['path']} isn't a valid {check['kind']}")
            if path.stat().st_size < int(check.get("min_bytes", 1)):
                return CheckResult(kind, False, f"{check['path']} is empty")
            return CheckResult(kind, True, f"{check['path']} ({path.stat().st_size} bytes)")

        if kind == "exact":
            path = workspace / check["path"]
            got = path.read_text(encoding="utf-8", errors="replace").strip() if path.is_file() else None
            ok = got is not None and got == str(check["expected"]).strip()
            return CheckResult(kind, ok, "matches" if ok else f"{check['path']}: {'missing' if got is None else repr(got[:80])}")

        if kind == "unchanged":
            path = workspace / check["path"]
            original = task.files.get(check["path"])
            got = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else None
            ok = original is not None and got is not None and got.replace("\r\n", "\n") == original
            return CheckResult(kind, ok, "unchanged" if ok else f"{check['path']} was modified or deleted")

        if kind == "python":
            interpreter = str(python or sys.executable)
            proc = subprocess.run([interpreter, "-I", "-c", check["code"]], cwd=workspace, capture_output=True, text=True, check=False,
                                  timeout=float(check.get("timeout_s", timeout_s)), encoding="utf-8", errors="replace")
            out = (proc.stdout + proc.stderr).strip().splitlines()
            tail = out[-1][:200] if out else ""
            return CheckResult(kind, proc.returncode == 0, check.get("label", "script passed") if proc.returncode == 0 else f"exit {proc.returncode}: {tail}")

        return CheckResult(kind or "?", False, f"unknown check type '{kind}'")
    except subprocess.TimeoutExpired:
        return CheckResult(kind, False, "check timed out")
    except (OSError, KeyError, ValueError) as e:
        return CheckResult(kind, False, f"check error: {e}")


def run_checks(task: Task, final: str, workspace: Path, python: Path | None = None) -> list[CheckResult]:
    return [check_one(c, task, final, workspace, python) for c in task.checks]
