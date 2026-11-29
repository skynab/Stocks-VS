"""Generate reference statistics with pandas/scipy to test the TypeScript stats engine against.

Usage:
    python scripts/stats_reference.py      # needs: pip install -r scripts/requirements-dev.txt

Writes src/lib/stats/__fixtures__/reference.json containing, for a set of asset pairs:
  - the exact input prices used (so tests don't change when the live data is refreshed),
  - expected n, Pearson r and p-value, Spearman rho and p-value, 95% CI, OLS slope/intercept,
    the full rolling-correlation series and the lagged correlations.
It also includes spot values of the Student t distribution and incomplete beta function.

This is a deliberately independent implementation (pandas resample + scipy.stats), not a port of
the TypeScript code.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import special, stats

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
OUT = ROOT / "src" / "lib" / "stats" / "__fixtures__" / "reference.json"

# Must match ROLLING_WINDOW and MAX_LAG in src/lib/stats/analyze.ts.
ROLLING_WINDOW = {"daily": 252, "weekly": 52, "monthly": 12}
MAX_LAG = {"daily": 20, "weekly": 12, "monthly": 12}
# Weeks run Monday-Sunday; months are calendar months. Matches periodKey() in series.ts.
RESAMPLE_RULE = {"weekly": "W-SUN", "monthly": "MS"}

CASES = [
    ("sp500", "gold", "monthly", "2016-01-01", "2025-12-31"),
    ("sp500", "bitcoin", "weekly", "2020-01-01", "2025-12-31"),
    ("sp500", "treasury_10y", "daily", "2022-01-01", "2024-12-31"),
    ("sp500", "housing", "monthly", "2016-01-01", "2025-12-31"),
    ("eurusd", "usd_index", "weekly", "2016-01-01", "2025-12-31"),
    ("bitcoin", "usd_index", "daily", "2023-01-01", "2024-12-31"),
    ("oil", "cpi", "monthly", "2016-01-01", "2025-12-31"),
]


def load(asset_id: str) -> tuple[pd.Series, str]:
    data = json.loads((DATA / f"{asset_id}.json").read_text(encoding="utf-8"))
    s = pd.Series({pd.Timestamp(d): v for d, v in data["series"]}, dtype="float64").sort_index()
    return s, data["kind"]


def to_returns(levels: pd.Series, kind: str) -> pd.Series:
    return np.log(levels / levels.shift(1)) if kind == "price" else levels.diff()


def analyze(a: pd.Series, a_kind: str, b: pd.Series, b_kind: str, freq: str) -> dict:
    if freq != "daily":
        a = a.resample(RESAMPLE_RULE[freq]).last().dropna()
        b = b.resample(RESAMPLE_RULE[freq]).last().dropna()
    levels = pd.concat([a.rename("a"), b.rename("b")], axis=1, join="inner")
    rets = pd.DataFrame({"a": to_returns(levels["a"], a_kind), "b": to_returns(levels["b"], b_kind)}).dropna()
    x, y = rets["a"].to_numpy(), rets["b"].to_numpy()

    pr = stats.pearsonr(x, y)
    ci = pr.confidence_interval(0.95)
    sr = stats.spearmanr(x, y)
    lr = stats.linregress(x, y)

    window = ROLLING_WINDOW[freq]
    rolling = rets["a"].rolling(window).corr(rets["b"]).dropna()

    lags = []
    for lag in range(-MAX_LAG[freq], MAX_LAG[freq] + 1):
        # x_t against y_{t+lag}
        pair = pd.DataFrame({"x": rets["a"].to_numpy(), "y": rets["b"].shift(-lag).to_numpy()}).dropna()
        lags.append({"lag": lag, "r": float(pair["x"].corr(pair["y"])), "n": int(len(pair))})

    return {
        "n": int(len(x)),
        "firstReturn": float(x[0]),
        "lastReturn": float(x[-1]),
        "pearson": float(pr.statistic),
        "pearsonP": float(pr.pvalue),
        "ci": [float(ci.low), float(ci.high)],
        "spearman": float(sr.statistic),
        "spearmanP": float(sr.pvalue),
        "beta": float(lr.slope),
        "alpha": float(lr.intercept),
        "rollingWindow": window,
        "rolling": [float(v) for v in rolling.to_numpy()],
        "lags": lags,
    }


def main() -> None:
    raw = {aid: load(aid) for aid in {c[0] for c in CASES} | {c[1] for c in CASES}}

    # Store only the input prices the cases need: each asset's union of case ranges.
    spans: dict[str, tuple[str, str]] = {}
    for a, b, _, start, end in CASES:
        for aid in (a, b):
            lo, hi = spans.get(aid, (start, end))
            spans[aid] = (min(lo, start), max(hi, end))
    inputs = {}
    for aid, (lo, hi) in sorted(spans.items()):
        s, kind = raw[aid]
        s = s.loc[lo:hi]
        inputs[aid] = {"kind": kind, "series": [[f"{d:%Y-%m-%d}", float(v)] for d, v in s.items()]}

    cases = []
    for a, b, freq, start, end in CASES:
        sa, ka = raw[a]
        sb, kb = raw[b]
        result = analyze(sa.loc[start:end], ka, sb.loc[start:end], kb, freq)
        cases.append({"a": a, "b": b, "frequency": freq, "from": start, "to": end, **result})
        print(f"{a:>8} vs {b:<13} {freq:<8} n={result['n']:<5} r={result['pearson']:+.4f}  "
              f"rho={result['spearman']:+.4f}  p={result['pearsonP']:.2e}")

    distributions = {
        "studentTTwoSided": [
            {"t": t, "df": df, "p": float(2 * stats.t.sf(abs(t), df))}
            for t, df in [(0.5, 3), (1.0, 10), (2.0, 30), (2.5, 118), (-1.7, 7), (4.0, 500), (10.0, 2000), (0.0, 50)]
        ],
        "incompleteBeta": [
            {"x": x, "a": a, "b": b, "value": float(special.betainc(a, b, x))}
            for x, a, b in [(0.1, 2, 3), (0.5, 0.5, 0.5), (0.9, 5, 1.5), (0.3, 30, 0.5), (0.999, 100, 0.5)]
        ],
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "generatedBy": "scripts/stats_reference.py",
        "scipy": __import__("scipy").__version__,
        "pandas": pd.__version__,
        "inputs": inputs,
        "cases": cases,
        "distributions": distributions,
    }
    OUT.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
