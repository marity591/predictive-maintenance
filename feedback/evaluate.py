"""Recompute scores and review budgets from title-free predictions. Python 3.10+."""
from __future__ import annotations
from argparse import ArgumentParser
from collections import Counter, defaultdict
from pathlib import Path
import json
import math
from statistics import mean

DATA = Path(__file__).with_name("predictions.json")
TAGS = ["rate-limits", "mcp", "model-behavior", "performance", "skills"]


def load_rows():
    rows = json.loads(DATA.read_text(encoding="utf-8"))
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("Duplicate issue identifiers")
    for r in rows:
        if not all(r[col] in TAGS for col in ("pred", "actual", "tfidf")):
            raise ValueError("Unknown label")
        if not math.isfinite(r["margin"]) or r["margin"] < 0:
            raise ValueError("Invalid margin")
    return rows


def scores(rows, key):
    pairs = Counter((r["actual"], r[key]) for r in rows)
    per_label = {}
    for label in TAGS:
        positives = sum(pairs[label, k] for k in TAGS)
        predictions = sum(pairs[k, label] for k in TAGS)
        per_label[label] = 2 * pairs[label, label] / max(1, positives + predictions)
    hits = sum(pairs[k, k] for k in TAGS)
    return hits, hits / len(rows), mean(per_label.values())


def select(rows, percent=30, disagreement_first=False):
    """Return selected IDs. A ranking operation never needs ground truth."""
    if not isinstance(percent, int) or not 0 <= percent <= 100:
        raise ValueError("Percent must be an integer from 0 to 100")
    def rank(r):
        defer = disagreement_first and r["tfidf"] == r["pred"]
        return defer, r["margin"], r["id"]
    batches = defaultdict(list)
    for r in rows:
        batches[r["period"]].append(r)
    chosen = set()
    for batch in batches.values():
        limit = len(batch) * percent // 100
        chosen.update(r["id"] for r in sorted(batch, key=rank)[:limit])
    return chosen


def compare(rows, percent=30):
    candidates = [{k: v for k, v in r.items() if k != "actual"} for r in rows]
    selected = select(candidates, percent)
    alternate = select(candidates, percent, True)
    wrong = {r["id"] for r in rows if r["pred"] != r["actual"]}
    fixed = {r["id"] for r in rows if r["margin"] < 0.06846272200345993}
    expected = 0.0
    for t in {r["period"] for r in rows}:
        ids = {r["id"] for r in rows if r["period"] == t}
        expected += len(ids & selected) * len(ids & wrong) / len(ids)
    missed = Counter((r["actual"], r["pred"]) for r in rows if r["id"] in wrong - selected)
    return {"reviewed":len(selected), "errors":len(wrong), "caught":len(selected & wrong),
            "missed":len(wrong - selected), "random_expectation":round(expected, 3),
            "disagreement_first":len(wrong & alternate), "top_missed":missed.most_common(3),
            "fixed_reviewed":len(fixed), "fixed_caught":len(wrong & fixed)}


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--percent", type=int, default=30)
    args = parser.parse_args()
    data = load_rows()
    for field, label in [("pred", "BGE"), ("tfidf", "TF-IDF")]:
        hits, accuracy, f1 = scores(data, field)
        print(f"{label:8} {hits}/{len(data)}   accuracy={accuracy:.2%}   macro-F1={f1:.4f}")
    print(json.dumps(compare(data, args.percent), indent=2))

