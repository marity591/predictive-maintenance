"""Recompute the latency example offline, without any model or Feishu account."""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
from stats import summarize

HERE = Path(__file__).resolve().parent


def rows(name):
    with (HERE / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def main():
    report = json.loads((HERE / "evidence.json").read_text(encoding="utf8"))
    case = report["latency"]
    series = defaultdict(list)
    for r in rows("calls.csv"):
        series[r["model"]].append(int(r["ms"]))
    table = rows("summary.csv")
    assert [r["model"] for r in table] == sorted(series) == ["Atlas", "Birch"]
    for row in table:
        name = row["model"]
        values = series[name]
        actual = summarize(values)
        expected = [len(values), round(sum(values) / len(values), 2), min(values), max(values)]
        assert actual == expected
        assert list(row.values()) == [name, str(expected[0]), f"{expected[1]:.2f}", str(expected[2]), str(expected[3])]
        print(name, str(expected[1]) + " ms", len(values), "samples")

    counts = Counter()
    for turn in case["calls"]:
        counts[turn["agent"]] += len(turn["tools"])
    assert counts == case["totals"] and sum(counts.values()) == 33
    checks = case["checks"]
    assert len(checks) == 16 and all(c["ok"] for c in checks)
    cases = [c for c in checks if c["kind"] == "Python 实跑"]
    assert len(cases) == 6
    for item in cases:
        try:
            result = summarize(*json.loads(item["inputs"]))
        except ValueError:
            assert item["expected"] == "raises:ValueError"
        else:
            assert result == json.loads(item["expected"])
    names = {p["who"] for p in report["rental"]["proposals"]}
    assert len(names) == 4
    for p in report["rental"]["proposals"]:
        assert p["target"] in names - {p["who"]} and p["comment"].strip()
    print("Recomputed both groups, ran 6 Python cases, counted 33 tool calls.")
    print("16 recorded checks. Open index.html to repeat the browser test.")


if __name__ == "__main__":
    main()

