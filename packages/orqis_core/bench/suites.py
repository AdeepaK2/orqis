"""Builds the benchmark suites from a seed. Every expected answer is computed here from the
generated data, so the ground truth is correct by construction and can be regenerated.

- ``data_analysis``  CSV analysis: growth rates, totals, missing values, correlation, medians
- ``doc_qa``         questions about a generated staff handbook (lookups and a small calculation)
- ``code_fix``       a small Python module with a bug and a test script that must pass

Run ``python experiments/benchmarks/generate.py`` to (re)write the .jsonl files.
"""

from __future__ import annotations

import itertools
import math
import random
import statistics
from typing import Any

MONTHS = ["2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06"]
MONTH_NAMES = {f"2025-{i:02d}": n for i, n in enumerate(
    ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], 1)}

# Reference solutions for code_fix tasks: used by the tests to prove each task's checks can pass.
REFERENCE_FIXES: dict[str, dict[str, str]] = {}


def _csv(header: list[str], rows: list[list[Any]]) -> str:
    return "\n".join([",".join(header), *(",".join("" if v is None else str(v) for v in r) for r in rows)]) + "\n"


def _python_check(code: str, label: str) -> dict[str, Any]:
    return {"type": "python", "code": code, "label": label}


def _run_script(name: str) -> dict[str, Any]:
    return _python_check(
        "import subprocess, sys\n"
        f"r = subprocess.run([sys.executable, {name!r}], capture_output=True, text=True, timeout=60)\n"
        "print((r.stdout + r.stderr)[-400:])\n"
        "sys.exit(r.returncode)\n",
        f"{name} passes")


# ---- data analysis ------------------------------------------------------------------------------
def _growth_task(rng: random.Random) -> dict[str, Any]:
    regions = ["North", "South", "East", "West", "Online"]
    rng.shuffle(regions)
    rates = {r: rng.uniform(-0.01, 0.035) for r in regions}
    star = regions[0]
    rates[star] = rng.uniform(0.07, 0.10)
    rows, revenue = [], {}
    for r in regions:
        v = rng.uniform(60_000, 110_000)
        series = []
        for m in MONTHS:
            series.append(round(v, 2))
            rows.append([m, r, round(v, 2)])
            v *= 1 + rates[r] + rng.uniform(-0.012, 0.012)
        revenue[r] = series
    avg = {r: 100 * statistics.fmean(b / a - 1 for a, b in itertools.pairwise(s)) for r, s in revenue.items()}
    best = max(avg, key=avg.__getitem__)
    rows.sort(key=lambda x: (x[0], x[1]))
    return {
        "id": "da-growth", "suite": "data_analysis", "tags": ["csv", "chart"],
        "prompt": "Analyse sales.csv: compute each region's average month-over-month revenue growth. Which region grew fastest, "
                  "and what was its average monthly growth in percent (2 decimals)? Also save a line chart of monthly revenue "
                  "per region as trend.png.",
        "files": {"sales.csv": _csv(["month", "region", "revenue"], rows)},
        "checks": [{"type": "contains", "text": best},
                   {"type": "number", "expected": round(avg[best], 2), "tol": 0.15, "near": best},
                   {"type": "file", "path": "trend.png", "kind": "png", "min_bytes": 2000}],
    }


def _totals_task(rng: random.Random) -> dict[str, Any]:
    products = ["Kettle", "Toaster", "Blender", "Mixer", "Grinder", "Juicer"]
    price = {p: round(rng.uniform(19, 149), 2) for p in products}
    rows, totals = [], dict.fromkeys(products, 0.0)
    for i in range(1, 61):
        p = rng.choice(products)
        q = rng.randint(1, 9)
        rows.append([1000 + i, p, q, price[p]])
        totals[p] += q * price[p]
    totals = {p: round(v, 2) for p, v in totals.items() if v}
    top = max(totals, key=totals.__getitem__)
    expected = repr(totals)
    return {
        "id": "da-totals", "suite": "data_analysis", "tags": ["csv", "aggregation"],
        "prompt": "In orders.csv, revenue is quantity × unit_price. Compute the total revenue per product and save it as "
                  "product_totals.csv with the columns product,revenue (highest first). Which product earned the most, and how much?",
        "files": {"orders.csv": _csv(["order_id", "product", "quantity", "unit_price"], rows)},
        "checks": [
            {"type": "contains", "text": top},
            {"type": "number", "expected": totals[top], "tol": 0.6, "near": top},
            _python_check(
                "import csv, sys\n"
                f"want = {expected}\n"
                "rows = list(csv.DictReader(open('product_totals.csv', encoding='utf-8')))\n"
                "got = {r['product'].strip(): float(r['revenue']) for r in rows}\n"
                "bad = [p for p in want if p not in got or abs(got[p] - want[p]) > 0.6]\n"
                "order = [r['product'].strip() for r in rows]\n"
                "assert not bad, f'wrong or missing totals: {bad}'\n"
                "assert order == sorted(order, key=lambda p: -got[p]), 'not sorted by revenue'\n",
                "product_totals.csv is correct"),
        ],
    }


def _missing_task(rng: random.Random) -> dict[str, Any]:
    cols = ["customer_id", "name", "email", "city", "signup_date", "plan"]
    worst = rng.choice(["email", "city", "plan"])
    rows, missing_rows, missing = [], 0, dict.fromkeys(cols, 0)
    for i in range(1, 81):
        r: list[Any] = [i, f"Customer {i}", f"c{i}@example.com", rng.choice(["Leeds", "Porto", "Lyon", "Graz"]),
                        f"2025-{rng.randint(1, 12):02d}-{rng.randint(1, 28):02d}", rng.choice(["free", "pro", "team"])]
        for j, c in enumerate(cols[1:], 1):
            p = 0.22 if c == worst else 0.05
            if rng.random() < p:
                r[j] = None
                missing[c] += 1
        missing_rows += any(v is None for v in r)
        rows.append(r)
    top = max(missing, key=missing.__getitem__)
    return {
        "id": "da-missing", "suite": "data_analysis", "tags": ["csv", "data-quality"],
        "prompt": "Check customers.csv for missing values. How many rows have at least one missing value, and which column has "
                  "the most missing values (and how many)?",
        "files": {"customers.csv": _csv(cols, rows)},
        "checks": [{"type": "number", "expected": missing_rows, "tol": 0},
                   {"type": "contains", "text": top},
                   {"type": "number", "expected": missing[top], "tol": 0, "near": top}],
    }


def _pearson(xs: list[float], ys: list[float]) -> float:
    mx, my = statistics.fmean(xs), statistics.fmean(ys)
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys, strict=True))
    return cov / math.sqrt(sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys))


def _corr_task(rng: random.Random) -> dict[str, Any]:
    rows, spend, visits, sales = [], [], [], []
    for w in range(1, 41):
        s = rng.uniform(1000, 6000)
        v = rng.uniform(2000, 9000)
        y = 3.1 * s + 0.4 * v + rng.gauss(0, 2600)
        spend.append(round(s, 2))
        visits.append(round(v))
        sales.append(round(y, 2))
        rows.append([w, spend[-1], visits[-1], sales[-1]])
    r_spend, r_visits = _pearson(spend, sales), _pearson(visits, sales)
    stronger = "ad_spend" if abs(r_spend) > abs(r_visits) else "visits"
    return {
        "id": "da-corr", "suite": "data_analysis", "tags": ["csv", "statistics"],
        "prompt": "Using marketing.csv, compute the Pearson correlation between ad_spend and sales, and between visits and sales "
                  "(2 decimals each). Which of the two is more strongly related to sales?",
        "files": {"marketing.csv": _csv(["week", "ad_spend", "visits", "sales"], rows)},
        "checks": [{"type": "number", "expected": round(r_spend, 2), "tol": 0.011},
                   {"type": "number", "expected": round(r_visits, 2), "tol": 0.011},
                   {"type": "contains", "any": [stronger, stronger.replace("_", " ")]}],
        "_stronger": stronger,
    }


def _median_task(rng: random.Random) -> dict[str, Any]:
    months = [f"2025-{m:02d}" for m in range(1, 13)]
    peak = rng.choice(months[2:10])
    rows, values = [], {m: [] for m in months}
    oid = 5000
    for m in months:
        for _ in range(rng.randint(14, 22)):
            oid += 1
            base = 68 if m == peak else 52
            v = round(max(5.0, rng.gauss(base, 14)), 2)
            values[m].append(v)
            rows.append([oid, f"{m}-{rng.randint(1, 28):02d}", v])
    medians = {m: statistics.median(v) for m, v in values.items()}
    best = max(medians, key=medians.__getitem__)
    return {
        "id": "da-median", "suite": "data_analysis", "tags": ["csv", "dates"],
        "prompt": "orders_2025.csv lists orders with their date and order value. Which month had the highest median order "
                  "value, and what was that median?",
        "files": {"orders_2025.csv": _csv(["order_id", "date", "value"], rows)},
        "checks": [{"type": "contains", "any": [best, MONTH_NAMES[best]]},
                   {"type": "number", "expected": round(medians[best], 2), "tol": 0.011}],
    }


# ---- document Q&A ---------------------------------------------------------------------------------
def _handbook(rng: random.Random) -> tuple[str, dict[str, Any]]:
    tiers = sorted(rng.sample(range(18, 31), 4))
    lead_limit, head_limit = rng.choice([500, 750, 1000]), rng.choice([3000, 5000, 7500])
    first = ["Dana", "Priya", "Mateo", "Ingrid", "Kofi", "Hana", "Lucas", "Amara"]
    last = ["Whitfield", "Okafor", "Lindqvist", "Moreau", "Tanaka", "Castillo", "Brennan", "Haddad"]
    rng.shuffle(first)
    rng.shuffle(last)
    head, cfo = f"{first[0]} {last[0]}", f"{first[1]} {last[1]}"
    remote_days = rng.choice([2, 3])
    core_start, core_end = rng.choice([(9, 15), (10, 15), (10, 16)])
    hotel = {"Tier 1": rng.choice([195, 210, 230]), "Tier 2": rng.choice([150, 165, 175]), "Tier 3": rng.choice([110, 120, 130])}
    filler = [
        ("## Equipment\n\nEach new starter receives a laptop, a monitor and a headset. Equipment requests go through the IT "
        "portal and are usually fulfilled within five working days. Lost equipment must be reported within 24 hours."),
        ("## Learning budget\n\nEvery employee has an annual learning budget that can be spent on courses, books and "
        "conferences. Unused budget does not carry over to the next year."),
        "## Parental leave\n\nParental leave is described in the separate family policy. Contact People Operations for details.",
        ("## Security\n\nUse the company password manager and enable two-factor authentication on every work account. "
        "Report phishing attempts to the security team."),
    ]
    doc = "\n\n".join([
        "# Northwind Analytics — Staff Handbook (2025)",
        "This handbook summarises the policies that apply to all permanent employees.",
        filler[0],
        ("## Annual leave\n\nAnnual leave depends on completed years of service:\n\n| Years of service | Days per year |\n|---|---|\n"
        f"| 0–2 | {tiers[0]} |\n| 3–5 | {tiers[1]} |\n| 6–9 | {tiers[2]} |\n| 10 or more | {tiers[3]} |\n\n"
        "Up to five unused days can be carried over to the first quarter of the following year."),
        filler[1],
        (f"## Expenses\n\nExpenses up to ${lead_limit:,} are approved by your team lead. Expenses above ${lead_limit:,} and up to "
        f"${head_limit:,} need the approval of the head of operations, currently {head}. Anything above ${head_limit:,} must "
        f"be approved by the chief financial officer, {cfo}. Receipts are required for every claim."),
        (f"## Hybrid work\n\nEmployees may work remotely up to {remote_days} days per week. Core hours, when everyone should be "
        f"reachable, are {core_start:02d}:00–{core_end:02d}:00 local time."),
        filler[2],
        "## Business travel\n\nHotel costs are reimbursed up to a nightly limit that depends on the city tier:\n\n"
        "| City tier | Hotel limit per night |\n|---|---|\n"
        + "".join(f"| {k} | ${v} |\n" for k, v in hotel.items())
        + "\nMeals are covered by a daily allowance described in the travel policy.",
        filler[3],
    ]) + "\n"
    facts = {"tiers": tiers, "lead_limit": lead_limit, "head_limit": head_limit, "head": head, "cfo": cfo,
             "remote_days": remote_days, "core_start": core_start, "hotel": hotel}
    return doc, facts


def _doc_tasks(rng: random.Random) -> list[dict[str, Any]]:
    doc, f = _handbook(rng)
    files = {"handbook.md": doc}
    years = rng.choice([6, 7, 8])
    amount = rng.randrange(f["lead_limit"] + 250, f["head_limit"] - 100, 50)
    nights = rng.choice([3, 4, 5])
    words = {2: "two", 3: "three"}[f["remote_days"]]
    start = f["core_start"]
    return [
        {"id": "doc-leave", "suite": "doc_qa", "tags": ["lookup", "table"], "files": files,
         "prompt": f"According to handbook.md, how many days of annual leave does an employee with {years} years of service get per year?",
         "checks": [{"type": "number", "expected": f["tiers"][2], "tol": 0}]},
        {"id": "doc-expense", "suite": "doc_qa", "tags": ["lookup", "rules"], "files": files,
         "prompt": f"According to handbook.md, who has to approve an expense of ${amount:,}? Give the person's name.",
         "checks": [{"type": "contains", "text": f["head"]}]},
        {"id": "doc-hybrid", "suite": "doc_qa", "tags": ["lookup"], "files": files,
         "prompt": "Based on handbook.md, how many days per week can employees work remotely, and when do core hours start?",
         "checks": [{"type": "contains", "any": [f"{f['remote_days']} days", f"{words} days", f"{f['remote_days']} remote"]},
                    {"type": "contains", "any": [f"{start:02d}:00", f"{start}:00", f"{start} am", f"{start}am", f"{start} a.m."]}]},
        {"id": "doc-hotel", "suite": "doc_qa", "tags": ["lookup", "calculation"], "files": files,
         "prompt": f"Using handbook.md: an employee travels to a Tier 2 city for {nights} nights. What is the maximum hotel cost "
                   "that will be reimbursed in total?",
         "checks": [{"type": "number", "expected": f["hotel"]["Tier 2"] * nights, "tol": 0}]},
    ]


# ---- code fixes -------------------------------------------------------------------------------------
_CODE: list[dict[str, str]] = [
    {
        "id": "cf-moving-average", "module": "series.py", "test": "test_series.py",
        "buggy": '"""Helpers for time series."""\n\n\ndef moving_average(values, window):\n'
                 '    """Mean of every full window of `window` consecutive values, in order."""\n'
                 '    if window <= 0:\n        raise ValueError("window must be positive")\n'
                 '    out = []\n    for i in range(len(values) - window):\n'
                 '        out.append(sum(values[i:i + window]) / window)\n    return out\n',
        "fixed": '"""Helpers for time series."""\n\n\ndef moving_average(values, window):\n'
                 '    """Mean of every full window of `window` consecutive values, in order."""\n'
                 '    if window <= 0:\n        raise ValueError("window must be positive")\n'
                 '    out = []\n    for i in range(len(values) - window + 1):\n'
                 '        out.append(sum(values[i:i + window]) / window)\n    return out\n',
        "tests": 'from series import moving_average\n\n'
                 'assert moving_average([1, 2, 3, 4], 2) == [1.5, 2.5, 3.5]\n'
                 'assert moving_average([5, 5, 5], 3) == [5.0]\n'
                 'assert moving_average([1, 2], 3) == []\n'
                 'try:\n    moving_average([1], 0)\n    raise SystemExit("window 0 must raise ValueError")\nexcept ValueError:\n    pass\n'
                 'print("all tests passed")\n',
    },
    {
        "id": "cf-median", "module": "stats_utils.py", "test": "test_stats_utils.py",
        "buggy": '"""Small statistics helpers."""\n\n\ndef median(values):\n'
                 '    """Median of a non-empty list of numbers."""\n'
                 '    if not values:\n        raise ValueError("median of empty list")\n'
                 '    n = len(values)\n    return values[n // 2]\n',
        "fixed": '"""Small statistics helpers."""\n\n\ndef median(values):\n'
                 '    """Median of a non-empty list of numbers."""\n'
                 '    if not values:\n        raise ValueError("median of empty list")\n'
                 '    xs = sorted(values)\n    n = len(xs)\n    mid = n // 2\n'
                 '    return xs[mid] if n % 2 else (xs[mid - 1] + xs[mid]) / 2\n',
        "tests": 'from stats_utils import median\n\n'
                 'assert median([3, 1, 2]) == 2\n'
                 'assert median([4, 1, 3, 2]) == 2.5\n'
                 'assert median([7]) == 7\n'
                 'assert median([10, 2, 8, 4, 6, 12]) == 7\n'
                 'print("all tests passed")\n',
    },
    {
        "id": "cf-word-count", "module": "text_tools.py", "test": "test_text_tools.py",
        "buggy": '"""Text helpers."""\n\nfrom collections import Counter\n\n\ndef top_words(text, n):\n'
                 '    """The n most common words, ignoring case and punctuation, as (word, count) pairs."""\n'
                 '    words = text.split()\n    return Counter(words).most_common(n)\n',
        "fixed": '"""Text helpers."""\n\nimport re\nfrom collections import Counter\n\n\ndef top_words(text, n):\n'
                 '    """The n most common words, ignoring case and punctuation, as (word, count) pairs."""\n'
                 '    words = re.findall(r"[a-z\']+", text.lower())\n    return Counter(words).most_common(n)\n',
        "tests": 'from text_tools import top_words\n\n'
                 'assert top_words("The cat. the CAT, the dog!", 2) == [("the", 3), ("cat", 2)]\n'
                 'assert top_words("Hello hello HELLO world", 1) == [("hello", 3)]\n'
                 'assert top_words("", 3) == []\n'
                 'print("all tests passed")\n',
    },
]


def _code_tasks() -> list[dict[str, Any]]:
    out = []
    for c in _CODE:
        REFERENCE_FIXES[c["id"]] = {c["module"]: c["fixed"]}
        out.append({
            "id": c["id"], "suite": "code_fix", "tags": ["python", "debugging"],
            "prompt": f"`python {c['test']}` fails. Find and fix the bug in {c['module']} so the tests pass, then run the tests "
                      f"to confirm. Do not change {c['test']}.",
            "files": {c["module"]: c["buggy"], c["test"]: c["tests"]},
            "checks": [_run_script(c["test"]), {"type": "unchanged", "path": c["test"]}],
        })
    return out


def build_suites(seed: int = 7) -> dict[str, list[dict[str, Any]]]:
    rng = random.Random(seed)
    data = [_growth_task(rng), _totals_task(rng), _missing_task(rng), _corr_task(rng), _median_task(rng)]
    for t in data:
        t.pop("_stronger", None)
    return {"data_analysis": data, "doc_qa": _doc_tasks(rng), "code_fix": _code_tasks()}
