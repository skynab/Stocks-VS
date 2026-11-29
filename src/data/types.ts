/** How an asset's values should be compared: prices by % change, rates by change in points. */
export type AssetKind = 'price' | 'rate'

/** One entry of public/data/manifest.json (written by scripts/fetch_data.py). */
export interface AssetMeta {
  id: string
  name: string
  /** Short name for chart labels and tooltips. */
  short: string
  category: string
  unit: string
  kind: AssetKind
  frequency: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual'
  /** Set for amounts not in US dollars (e.g. 'EUR'); those aren't adjusted with US CPI. */
  currency?: string
  symbol: string
  notes?: string
  source: string
  sourceLabel: string
  sourceUrl: string
  updated: string
  /** First and last observation dates, YYYY-MM-DD. */
  start: string
  end: string
  count: number
  file: string
}

export interface Manifest {
  generated: string
  assets: AssetMeta[]
}

/** [timestamp in UTC milliseconds, value] */
export type Point = [number, number]

export interface AssetSeries {
  meta: AssetMeta
  /** Sorted ascending by time, one point per date. */
  points: Point[]
}
