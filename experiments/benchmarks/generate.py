"""Write the benchmark suites (experiments/benchmarks/*.jsonl) from a seed.

    .venv\\Scripts\\python experiments\\benchmarks\\generate.py [--seed 7]

The same seed always produces the same tasks and expected answers.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from orqis_core.bench.suites import build_suites


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", type=Path, default=Path(__file__).parent)
    args = ap.parse_args()
    for suite, tasks in build_suites(args.seed).items():
        path = args.out / f"{suite}.jsonl"
        path.write_text("".join(json.dumps(t, ensure_ascii=False) + "\n" for t in tasks), encoding="utf-8", newline="\n")
        print(f"{path.name}: {len(tasks)} tasks")


if __name__ == "__main__":
    main()
