"""Download historical prices for every asset in assets.yaml and write them to public/data/.

Usage:
    python scripts/fetch_data.py                     # fetch every asset
    python scripts/fetch_data.py --only sp500 bitcoin
    python scripts/fetch_data.py --list              # show the asset registry

Sources:
    fred   FRED (St. Louis Fed). Uses the public CSV download, which needs no key. If
           FRED_API_KEY is set (env var or .env in the repo root), the official API is used as a
           fallback when the CSV download fails.
    yahoo  Yahoo Finance via the yfinance package (unofficial). Prices are adjusted for splits
           and dividends, so ETFs like TLT reflect total return.

Each asset is written to public/data/<id>.json, and public/data/manifest.json lists every asset
file that exists. If a download fails, or returns much less data than the file already on disk,
the existing file is kept and the script exits with status 1 after processing the other assets.
"""

from __future__ import annotations

import argparse
import io
import json
import math
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import pandas as pd
import requests
import yaml
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
ASSETS_FILE = Path(__file__).resolve().parent / "assets.yaml"
OUTPUT_DIR = ROOT / "public" / "data"
MANIFEST_FILE = OUTPUT_DIR / "manifest.json"

USER_AGENT = "stocks-vs-data-fetcher/1.0"
HTTP_TIMEOUT = 60
RETRIES = 3

# Refuse to overwrite an existing file if the new download has fewer than this share of its points.
MIN_KEEP_RATIO = 0.9

# Data-quality warning thresholds.
MAX_GAP_DAYS = {"daily": 10, "weekly": 21, "monthly": 62, "quarterly": 120, "annual": 400}
MAX_ABS_LOG_RETURN = 0.5  # a >~65% jump or >~40% drop in one period is worth a look
MAX_ABS_RATE_CHANGE = 2.0  # percentage points in one period, for kind == "rate"


class FetchError(Exception):
    pass


# --------------------------------------------------------------------------------------------
# Registry
# --------------------------------------------------------------------------------------------


def load_assets() -> list[dict]:
    with ASSETS_FILE.open(encoding="utf-8") as f:
        assets = yaml.safe_load(f)["assets"]
    required = {"id", "name", "short", "category", "source", "symbol", "unit", "kind", "frequency"}
    seen = set()
    for a in assets:
        missing = required - a.keys()
        if missing:
            raise ValueError(f"asset {a.get('id', '?')} is missing fields: {sorted(missing)}")
        if a["id"] in seen:
            raise ValueError(f"duplicate asset id: {a['id']}")
        if a["source"] not in FETCHERS:
            raise ValueError(f"asset {a['id']}: unknown source {a['source']!r}")
        if a["kind"] not in ("price", "rate"):
            raise ValueError(f"asset {a['id']}: kind must be 'price' or 'rate'")
        seen.add(a["id"])
    return assets


# --------------------------------------------------------------------------------------------
# Fetchers: each returns a float Series indexed by a tz-naive DatetimeIndex (one row per date)
# --------------------------------------------------------------------------------------------


def _http_get(url: str, params: dict | None = None) -> requests.Response:
    last_err: Exception | None = None
    for attempt in range(1, RETRIES + 1):
        try:
            resp = requests.get(url, params=params, timeout=HTTP_TIMEOUT, headers={"User-Agent": USER_AGENT})
            resp.raise_for_status()
            return resp
        except requests.RequestException as e:
            last_err = e
            status = getattr(e.response, "status_code", None)
            if status is not None and 400 <= status < 500 and status != 429:
                break  # client errors (bad series id, bad key) won't fix themselves
            if attempt < RETRIES:
                time.sleep(2**attempt)
    raise FetchError(f"GET {url} failed: {last_err}")


def _fred_csv(symbol: str) -> pd.Series:
    resp = _http_get("https://fred.stlouisfed.org/graph/fredgraph.csv", {"id": symbol})
    df = pd.read_csv(io.StringIO(resp.text), na_values=["."])
    if df.shape[1] != 2 or symbol not in df.columns:
        raise FetchError(f"unexpected FRED CSV columns for {symbol}: {list(df.columns)}")
    return pd.Series(df[symbol].to_numpy(), index=pd.to_datetime(df.iloc[:, 0]), dtype="float64")


def _fred_api(symbol: str, api_key: str) -> pd.Series:
    resp = _http_get(
        "https://api.stlouisfed.org/fred/series/observations",
        {"series_id": symbol, "api_key": api_key, "file_type": "json"},
    )
    obs = resp.json().get("observations", [])
    values = pd.to_numeric(pd.Series([o["value"] for o in obs]), errors="coerce")
    return pd.Series(values.to_numpy(), index=pd.to_datetime([o["date"] for o in obs]), dtype="float64")


def fetch_fred(symbol: str) -> pd.Series:
    try:
        return _fred_csv(symbol)
    except FetchError as csv_err:
        api_key = os.getenv("FRED_API_KEY")
        if not api_key:
            raise
        print(f"    CSV download failed ({csv_err}); trying the FRED API", file=sys.stderr)
        return _fred_api(symbol, api_key)


def fetch_yahoo(symbol: str) -> pd.Series:
    import yfinance as yf  # imported lazily: slow to import and only needed for Yahoo assets

    last_err: Exception | None = None
    for attempt in range(1, RETRIES + 1):
        try:
            df = yf.Ticker(symbol).history(period="max", interval="1d", auto_adjust=True)
            if df.empty:
                raise FetchError(f"Yahoo returned no data for {symbol}")
            close = df["Close"]
            # Yahoo timestamps are exchange-local midnight; keep only the calendar date.
            dates = pd.to_datetime(close.index.strftime("%Y-%m-%d"))
            return pd.Series(close.to_numpy(), index=dates, dtype="float64")
        except Exception as e:  # yfinance raises a variety of exception types
            last_err = e
            if attempt < RETRIES:
                time.sleep(2**attempt)
    raise FetchError(f"Yahoo download for {symbol} failed after {RETRIES} attempts: {last_err}")


EUROSTAT_API = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/"


def parse_period(code: str) -> pd.Timestamp:
    """Eurostat time codes -> first day of the period: "2025", "2026-Q3", "2026-03"."""
    if len(code) == 4:
        return pd.Timestamp(int(code), 1, 1)
    year, rest = code.split("-")
    if rest.startswith("Q"):
        return pd.Timestamp(int(year), 3 * int(rest[1:]) - 2, 1)
    return pd.Timestamp(int(year), int(rest), 1)


def fetch_eurostat(dataset: str, filters: dict) -> pd.Series:
    """One series from a Eurostat dataset. The filters must pin every dimension except time."""
    resp = _http_get(EUROSTAT_API + dataset, {k: str(v) for k, v in filters.items()})
    data = resp.json()
    if "value" not in data:
        raise FetchError(f"Eurostat returned no values for {dataset}: {str(data)[:200]}")
    for dim, size in zip(data["id"], data["size"]):
        if dim != "time" and size != 1:
            raise FetchError(f"Eurostat {dataset}: dimension {dim!r} matches {size} values; add a filter for it")
    # With every other dimension of size 1, the flat value index is the time position.
    code_at = {pos: code for code, pos in data["dimension"]["time"]["category"]["index"].items()}
    items = sorted((parse_period(code_at[int(k)]), float(v)) for k, v in data["value"].items())
    return pd.Series([v for _, v in items], index=pd.DatetimeIndex([d for d, _ in items]), dtype="float64")


FETCHERS = {
    "fred": lambda a: fetch_fred(a["symbol"]),
    "yahoo": lambda a: fetch_yahoo(a["symbol"]),
    "eurostat": lambda a: fetch_eurostat(a["symbol"], a.get("filters", {})),
}

SOURCE_INFO = {
    "fred": ("FRED, Federal Reserve Bank of St. Louis", "https://fred.stlouisfed.org/series/{symbol}"),
    "yahoo": ("Yahoo Finance", "https://finance.yahoo.com/quote/{symbol}"),
    "eurostat": ("Eurostat", "https://ec.europa.eu/eurostat/databrowser/view/{symbol}/default/table"),
}


# --------------------------------------------------------------------------------------------
# Cleaning and validation
# --------------------------------------------------------------------------------------------


def clean(series: pd.Series, asset: dict) -> tuple[pd.Series, list[str]]:
    """Drop missing/invalid values, sort, and de-duplicate. Returns the series and a list of notes."""
    notes: list[str] = []
    s = series.copy()
    s.index = pd.DatetimeIndex(s.index).normalize()

    n_missing = int(s.isna().sum())
    s = s.dropna()
    if n_missing:
        notes.append(f"dropped {n_missing} missing values (holidays / no observation)")

    if asset["kind"] == "price":
        bad = s[s <= 0]
        if len(bad):
            dates = ", ".join(f"{d:%Y-%m-%d}={v:g}" for d, v in bad.head(5).items())
            notes.append(f"dropped {len(bad)} non-positive prices (log returns undefined): {dates}")
            s = s[s > 0]

    if asset.get("invert"):
        # e.g. FRED quotes yen per dollar; store dollars per yen so every currency reads the same way.
        if (s <= 0).any():
            raise FetchError("cannot invert a series with non-positive values")
        s = 1.0 / s
        notes.append("inverted (1 / value)")

    s = s.sort_index()
    n_dupes = int(s.index.duplicated(keep="last").sum())
    if n_dupes:
        s = s[~s.index.duplicated(keep="last")]
        notes.append(f"dropped {n_dupes} duplicate dates")

    if asset.get("transform") == "yoy_pct":
        # Percent change from the same date a year earlier, e.g. CPI index -> inflation rate.
        targets = s.index - pd.DateOffset(years=1)
        # A base month can be missing (US CPI for Oct 2025 was never published). Interpolate it from
        # its neighbours, but only across short gaps, never across a long hole in the data.
        grid = s.index.union(targets)
        base = s.reindex(grid).interpolate(method="time", limit_area="inside")
        obs = s.index.to_series()
        span = obs.reindex(grid, method="bfill") - obs.reindex(grid, method="ffill")
        base[(span.dt.days > 62).to_numpy() & ~grid.isin(s.index)] = float("nan")
        n_interp = int((~targets.isin(s.index) & base.reindex(targets).notna().to_numpy()).sum())
        s = ((s / base.reindex(targets).to_numpy() - 1) * 100).dropna()
        notes.append("converted to % change from a year earlier")
        if n_interp:
            notes.append(f"{n_interp} year-earlier value(s) interpolated across a one-period gap")
    elif asset.get("transform"):
        raise FetchError(f"unknown transform {asset['transform']!r}")

    if asset.get("shift_years"):
        # e.g. Eurostat's survey year N reports income earned in year N-1: date it to the income year.
        n = int(asset["shift_years"])
        s.index = s.index - pd.DateOffset(years=n)
        notes.append(f"dates shifted back {n} year(s)")

    if asset.get("start"):
        cutoff = pd.Timestamp(str(asset["start"]))
        n_before = int((s.index < cutoff).sum())
        if n_before:
            s = s[s.index >= cutoff]
            notes.append(f"dropped {n_before} observations before configured start {cutoff:%Y-%m-%d}")

    # Never publish an observation dated in the future.
    today = pd.Timestamp(datetime.now(timezone.utc).date())
    s = s[s.index <= today]

    if s.empty:
        raise FetchError("no valid observations after cleaning")
    return s, notes


def validate(s: pd.Series, asset: dict) -> list[str]:
    """Return human-readable warnings about gaps and suspicious jumps. Does not modify the data."""
    warnings: list[str] = []

    max_gap = MAX_GAP_DAYS.get(asset["frequency"])
    if max_gap and len(s) > 1:
        gaps = s.index.to_series().diff().dt.days
        big = gaps[gaps > max_gap]
        if len(big):
            examples = ", ".join(f"{int(g)}d before {d:%Y-%m-%d}" for d, g in big.head(3).items())
            warnings.append(f"{len(big)} gap(s) longer than {max_gap} days: {examples}")

    if asset["kind"] == "price":
        moves = (s / s.shift(1)).apply(math.log).dropna()
        big = moves[moves.abs() > MAX_ABS_LOG_RETURN]
        label = "log return"
    else:
        moves = s.diff().dropna()
        big = moves[moves.abs() > MAX_ABS_RATE_CHANGE]
        label = "change"
    if len(big):
        examples = ", ".join(f"{d:%Y-%m-%d} ({v:+.2f})" for d, v in big.head(3).items())
        warnings.append(f"{len(big)} period(s) with {label} beyond threshold: {examples}")

    return warnings


# --------------------------------------------------------------------------------------------
# Output
# --------------------------------------------------------------------------------------------

META_FIELDS = ("id", "name", "short", "category", "unit", "kind", "frequency", "symbol", "currency", "notes")


def round_value(v: float) -> float:
    """4 decimals for ordinary values; 6 significant digits below 1 (e.g. $0.006712 per yen)."""
    return round(v, 4) if abs(v) >= 1 else float(f"{v:.6g}")


def build_payload(s: pd.Series, asset: dict) -> dict:
    source_label, url_template = SOURCE_INFO[asset["source"]]
    meta = {k: asset[k] for k in META_FIELDS if k in asset}
    return {
        **meta,
        "source": asset["source"],
        "sourceLabel": source_label,
        "sourceUrl": url_template.format(symbol=quote(asset["symbol"], safe="")),
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "start": f"{s.index[0]:%Y-%m-%d}",
        "end": f"{s.index[-1]:%Y-%m-%d}",
        "count": int(len(s)),
        "series": [[f"{d:%Y-%m-%d}", round_value(float(v))] for d, v in s.items()],
    }


def existing_count(path: Path) -> int | None:
    if not path.exists():
        return None
    try:
        return int(json.loads(path.read_text(encoding="utf-8"))["count"])
    except (ValueError, KeyError, TypeError):
        return None


def read_json(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


# Yahoo recomputes dividend-adjusted history on every request, so values can wobble in the last
# rounded digit (~1e-6 relative) with no real change. Differences this small don't count.
SERIES_REL_TOLERANCE = 1e-5


def series_equivalent(old: list, new: list) -> bool:
    if len(old) != len(new):
        return False
    for (d0, v0), (d1, v1) in zip(old, new):
        if d0 != d1 or abs(v1 - v0) > SERIES_REL_TOLERANCE * max(abs(v0), abs(v1), 1e-9):
            return False
    return True


def same_content(old: dict | None, new: dict, ignore: str) -> bool:
    """True if two payloads match apart from one timestamp field (and rounding noise in "series")."""
    if old is None:
        return False
    strip = lambda d: {k: v for k, v in d.items() if k not in (ignore, "series")}  # noqa: E731
    return strip(old) == strip(new) and series_equivalent(old.get("series", []), new.get("series", []))


def write_json(path: Path, payload: dict) -> None:
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8", newline="\n")
    tmp.replace(path)


def write_manifest(assets: list[dict]) -> int:
    """List every asset (in registry order) whose data file exists, with metadata but no series."""
    entries = []
    for asset in assets:
        path = OUTPUT_DIR / f"{asset['id']}.json"
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        data.pop("series", None)
        data["file"] = path.name
        entries.append(data)
    manifest = {"generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "assets": entries}
    # Leave the file alone when only the timestamp would change, so scheduled runs don't commit noise.
    if not same_content(read_json(MANIFEST_FILE), manifest, ignore="generated"):
        MANIFEST_FILE.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    return len(entries)


# --------------------------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------------------------


def process(asset: dict, force: bool) -> bool:
    print(f"{asset['id']} ({asset['source']}:{asset['symbol']})")
    path = OUTPUT_DIR / f"{asset['id']}.json"
    try:
        raw = FETCHERS[asset["source"]](asset)
        s, notes = clean(raw, asset)
    except FetchError as e:
        print(f"    ERROR: {e}; keeping existing file" if path.exists() else f"    ERROR: {e}", file=sys.stderr)
        return False

    for note in notes:
        print(f"    note: {note}")
    for warning in validate(s, asset):
        print(f"    warning: {warning}")

    old = existing_count(path)
    if old and not force and len(s) < old * MIN_KEEP_RATIO:
        print(
            f"    ERROR: new data has {len(s)} points vs {old} on disk; keeping existing file "
            "(use --force to overwrite)",
            file=sys.stderr,
        )
        return False

    payload = build_payload(s, asset)
    # Keep the old file (and its "updated" timestamp) when the data itself hasn't changed.
    if same_content(read_json(path), payload, ignore="updated"):
        print(f"    unchanged ({payload['count']} points, through {payload['end']})")
        return True
    write_json(path, payload)
    size_kb = path.stat().st_size / 1024
    print(f"    {payload['count']} points, {payload['start']} -> {payload['end']}, {size_kb:.0f} KB")
    return True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fetch historical asset prices into public/data/.")
    parser.add_argument("--only", nargs="+", metavar="ID", help="fetch only these asset ids")
    parser.add_argument("--list", action="store_true", help="list the assets in assets.yaml and exit")
    parser.add_argument(
        "--force", action="store_true", help="overwrite files even if the new download is much smaller"
    )
    args = parser.parse_args(argv)

    load_dotenv(ROOT / ".env")
    assets = load_assets()

    if args.list:
        for a in assets:
            print(f"{a['id']:<14} {a['source']:<6} {a['symbol']:<11} {a['frequency']:<9} {a['name']}")
        return 0

    selected = assets
    if args.only:
        unknown = set(args.only) - {a["id"] for a in assets}
        if unknown:
            parser.error(f"unknown asset id(s): {', '.join(sorted(unknown))}")
        selected = [a for a in assets if a["id"] in args.only]

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    failed = [a["id"] for a in selected if not process(a, args.force)]

    n = write_manifest(assets)
    print(f"\nmanifest.json lists {n} asset(s)")
    if failed:
        print(f"FAILED: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
