# Stocks-VS — Project Plan

A website that overlays the historical prices of different asset classes (S&P 500, Bitcoin,
the US dollar, housing, bonds, gold, …) and measures how closely they move together.

---

## 1. Key design decisions (recommended defaults)

| Decision | Recommendation | Why |
|---|---|---|
| Architecture | **Static site + pre-fetched data files** | No server to run or pay for. Data APIs are called by a script, not the browser, so API keys stay private and browser cross-origin (CORS) blocks don't matter. |
| Data fetching | **Python script** (`pandas`, `requests`, `yfinance`) | Best ecosystem for financial time series. |
| Data storage | **JSON files in the repo** (`public/data/*.json`) | Simple and versioned. Prices for ~10 assets total only a few MB. |
| Frontend | **Vite + TypeScript + React** | Fast dev server, type safety, easy to deploy as static files. |
| Charts | **Apache ECharts** (or Plotly) | Handles time series, zoom/pan, scatter plots and heatmaps in one library. |
| Statistics | **Computed in the browser (TypeScript)** | Results update instantly when you change the date range or assets. The math is light. |
| Hosting | **GitHub Pages** (the repo already points to GitHub) | Free, and deploys automatically on push. |
| Data refresh | **GitHub Actions on a schedule** (e.g. daily) | Re-runs the fetch script and commits fresh data. |

## 2. Data sources (candidate list, to be verified in Phase 1)

Most series come from **FRED** (St. Louis Fed). Its public CSV download needs no API key (verified in Phase 1); a key is optional and only used as a fallback.

| Asset | Source / series | Frequency | Notes |
|---|---|---|---|
| S&P 500 | Yahoo Finance `^GSPC` (via yfinance); FRED `SP500` as backup | Daily | FRED only keeps ~10 years. Yahoo goes back to 1927. Shiller's dataset covers monthly back to 1871 if we want the long view. |
| Nasdaq | Yahoo `^IXIC` / FRED `NASDAQCOM` | Daily | Optional |
| Bitcoin | FRED `CBBTCUSD` (Coinbase) or Yahoo `BTC-USD` | Daily | Data starts around 2014 |
| US Dollar | FRED `DTWEXBGS` (broad trade-weighted dollar index) | Daily | Plus specific pairs, e.g. `DEXUSEU` (EUR/USD), `DEXJPUS` |
| Housing | FRED `CSUSHPINSA` (Case-Shiller National) | **Monthly** | `MSPUS` (median sale price) is quarterly |
| Bonds | FRED `DGS10` (10-yr Treasury **yield**); Yahoo `TLT` / `AGG` (bond **prices**) | Daily | Yields move the opposite way from bond prices. We should offer both and label them clearly. |
| Gold | Yahoo `GC=F` or `GLD` | Daily | FRED's gold series was discontinued |
| Oil | FRED `DCOILWTICO` | Daily | Optional |
| Inflation (CPI) | FRED `CPIAUCSL` | Monthly | Used for the "inflation-adjusted" toggle |

**Data format (one file per asset):**
```json
{ "id": "sp500", "name": "S&P 500", "unit": "index", "frequency": "daily",
  "source": "Yahoo Finance ^GSPC", "updated": "2026-11-28",
  "series": [["1950-01-03", 16.66], ["1950-01-04", 16.85], ...] }
```
Plus a `manifest.json` that lists every asset with its metadata and date range.

## 3. Statistical approach (the part to get right)

1. **Correlate returns, not price levels.** Almost every asset trends upward over decades, so raw
   prices show high "correlation" even between unrelated things. This is called spurious correlation.
   We correlate period-over-period **log returns**, `ln(Pₜ / Pₜ₋₁)`. For yields, we use the change in
   the yield instead.
2. **Align frequencies.** Housing is monthly while stocks are daily. Before comparing, convert both
   series to a shared frequency (daily → weekly → monthly, using the last value of each period),
   then keep only the dates both series have.
3. **Metrics to show:**
   - **Pearson r**: strength of the linear relationship (−1 to +1)
   - **Spearman ρ**: rank-based version, less sensitive to extreme outliers like crashes
   - **R²**: the share of one asset's movement that the other "explains"
   - **p-value and 95% confidence interval**: is the correlation distinguishable from zero?
   - **Sample size (n)**: how many overlapping periods the result rests on
   - **Rolling correlation**: how the relationship changes over time (e.g. a 12-month window)
   - **Lagged correlation** (optional): does one asset lead the other by N periods?
   - **Beta** (optional): how much asset B moves for each 1% move in asset A
4. **Overlay display modes:** "growth of 100" (each series rebased to 100 at the range start, log
   scale by default) or % change. **No dual-axis charts**: two y-scales on one plot suggest
   correlations that aren't there. Rates (yields) are percentages, not prices, so they get their own
   chart below the price chart on the same time axis. An optional toggle adjusts prices for
   inflation using CPI (Phase 5).
5. **Plain-English labels** next to the numbers, e.g. "r = 0.42: moderate positive," plus a
   standing note that correlation ≠ causation.

## 4. Site layout (first version)

- **Controls bar:** asset multi-select, date range (preset buttons 1Y/5Y/10Y/Max plus custom),
  frequency (daily/weekly/monthly), display mode, inflation toggle.
- **Overlay chart:** all selected price assets on one time-series chart; drag across it to zoom into
  a period (the lines rebase at the new start). Rates get a separate chart below.
- **Correlation matrix:** a heatmap of every pair. Clicking a cell opens the details for that pair.
- **Pair detail panel:** scatter plot of returns with a fitted line, the full statistics, the
  rolling-correlation chart, and the lag chart.
- **Shareable URL:** the current selection is saved in the URL so a view can be bookmarked or shared.
- Responsive layout with light and dark mode.

## 5. Phases

### Phase 0 — Project setup ✅
- Scaffold the Vite + React + TS app, Python `scripts/` folder, `.gitignore`, README.
- **Done when:** `npm run dev` shows a blank page and `python scripts/fetch_data.py --help` runs.

### Phase 1 — Data pipeline ✅
- Write one fetcher per source (FRED, Yahoo) plus a registry of assets (`scripts/assets.yaml`).
- Clean the data: drop missing values, sort, remove duplicates, check for gaps and outliers.
- Write the per-asset JSON files and `manifest.json`.
- **Done when:** one command fetches every asset and the JSON files look right on spot checks.

### Phase 2 — Overlay chart ✅
- Load the manifest and data files, then add the asset picker, date range, and display modes
  (rebased to 100, log, % change).
- **Done when:** you can overlay S&P 500, Bitcoin and housing on one chart and zoom around.

### Phase 3 — Statistics engine (TypeScript, with unit tests) ✅
- Resampling and alignment, log returns, Pearson, Spearman, p-values (t-distribution), confidence
  intervals (Fisher z), rolling correlation, lagged correlation.
- Unit-test every function against known values (e.g. compare with numpy/scipy output).
- **Done when:** the tests pass and the results match a Python reference calculation.

### Phase 4 — Correlation views ✅
- Correlation-matrix heatmap, pair detail panel (scatter plot, stats card, rolling and lag charts),
  plain-English interpretations.
- **Done when:** picking any two assets shows a complete, correct breakdown.

### Phase 5 — Polish ✅
- Inflation-adjust toggle, shareable URLs, explanatory tooltips and a "How to read this" section,
  mobile layout, dark mode, loading and error states, a note on each asset's data source and coverage.

### Phase 6 — Deploy and automate ✅
- GitHub Actions workflow 1: build the site and deploy it to GitHub Pages on every push to `main`.
- GitHub Actions workflow 2: run the fetch script daily and commit the data if it changed.
- **Done when:** the site is live at `https://<user>.github.io/Stocks-VS/` and refreshes on its own.

### Later ideas (optional)
- Add your own ticker (fetched live through a small serverless function)
- Correlation during specific periods (2008, COVID, rate-hike cycles) as preset date ranges
- Export a chart as PNG or the aligned data as CSV
- More assets: international indices, commodities, real estate funds (REITs), M2 money supply

## 6. Open questions to confirm before Phase 0
1. Is the stack OK (React + TypeScript + Python), or would you prefer something else?
2. Is GitHub Pages OK for hosting? The repo would need to be public on a free GitHub plan.
3. ~~FRED API key~~ — not needed; FRED's CSV download works without one.
4. Any assets to add to or drop from the list in section 2?
