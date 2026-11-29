"""Download historical prices for every asset in assets.yaml and write them to public/data/.

Usage:
    python scripts/fetch_data.py            # fetch every asset
    python scripts/fetch_data.py --only sp500 bitcoin
    python scripts/fetch_data.py --list     # show the asset registry

FRED series need a free API key in the FRED_API_KEY environment variable (or a .env file in the
repo root). Get one at https://fred.stlouisfed.org/docs/api/api_key.html
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import yaml
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
ASSETS_FILE = Path(__file__).resolve().parent / "assets.yaml"
OUTPUT_DIR = ROOT / "public" / "data"


def load_assets() -> list[dict]:
    with ASSETS_FILE.open(encoding="utf-8") as f:
        return yaml.safe_load(f)["assets"]


def fetch_asset(asset: dict) -> None:
    # Implemented in Phase 1 (FRED + Yahoo fetchers, cleaning, JSON output).
    raise NotImplementedError(f"Fetching is not implemented yet ({asset['source']}:{asset['symbol']})")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Fetch historical asset prices into public/data/.")
    parser.add_argument("--only", nargs="+", metavar="ID", help="fetch only these asset ids")
    parser.add_argument("--list", action="store_true", help="list the assets in assets.yaml and exit")
    args = parser.parse_args(argv)

    load_dotenv(ROOT / ".env")
    assets = load_assets()

    if args.list:
        for a in assets:
            print(f"{a['id']:<14} {a['source']:<6} {a['symbol']:<11} {a['frequency']:<9} {a['name']}")
        return 0

    if args.only:
        unknown = set(args.only) - {a["id"] for a in assets}
        if unknown:
            parser.error(f"unknown asset id(s): {', '.join(sorted(unknown))}")
        assets = [a for a in assets if a["id"] in args.only]

    if any(a["source"] == "fred" for a in assets) and not os.getenv("FRED_API_KEY"):
        print("FRED_API_KEY is not set. Copy .env.example to .env and add your key.", file=sys.stderr)
        return 1

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    for asset in assets:
        fetch_asset(asset)
    return 0


if __name__ == "__main__":
    sys.exit(main())
