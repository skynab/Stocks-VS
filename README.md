# Stocks-VS

Overlay the price history of the S&P 500, Bitcoin, the US dollar, housing, bonds, gold and more,
and measure how closely they move together (Pearson and Spearman correlation, rolling correlation,
and more).

See [PLAN.md](PLAN.md) for the design and the phased build plan.

## Project layout

```
public/data/        JSON price files produced by the fetch script (served by the site)
scripts/            Python data pipeline
  assets.yaml       registry of assets: source, symbol, frequency, ...
  fetch_data.py     downloads the data and writes public/data/*.json
src/                React + TypeScript website
```

## Setup

Requirements: Node.js 20+ and Python 3.11+.

### Website

```powershell
npm install
npm run dev
```

Then open the URL it prints (http://localhost:5173/Stocks-VS/).

### Data pipeline

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r scripts/requirements.txt
.venv\Scripts\python scripts/fetch_data.py --list           # show the asset registry
.venv\Scripts\python scripts/fetch_data.py                  # fetch everything
.venv\Scripts\python scripts/fetch_data.py --only sp500 gold # fetch some assets
```

No API keys are needed: FRED data comes from its public CSV download and market data from Yahoo
Finance. A FRED API key in `.env` (see `.env.example`) is optional and only used as a fallback.

To add an asset, add an entry to `scripts/assets.yaml` and re-run the script. Each run rewrites
`public/data/<id>.json` and `public/data/manifest.json`. If a download fails or returns much less
data than before, the existing file is kept and the script exits with status 1.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the local dev server |
| `npm run build` | Type-check and build the site into `dist/` |
| `npm run preview` | Serve the built site locally |
| `npm run lint` | Lint the code with oxlint |
