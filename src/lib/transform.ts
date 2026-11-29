import type { AssetMeta, Point } from '../data/types'
import { parseDate, subtractYears, YEAR_MS } from './dates'

export interface DateRange {
  from: number
  to: number
}

export type RangePreset = '1Y' | '5Y' | '10Y' | '20Y' | 'overlap' | 'all'

export const RANGE_PRESETS: { id: RangePreset; label: string; title: string }[] = [
  { id: '1Y', label: '1Y', title: 'Last year' },
  { id: '5Y', label: '5Y', title: 'Last 5 years' },
  { id: '10Y', label: '10Y', title: 'Last 10 years' },
  { id: '20Y', label: '20Y', title: 'Last 20 years' },
  { id: 'overlap', label: 'Overlap', title: 'The period every selected asset has data for' },
  { id: 'all', label: 'All', title: 'Full history of every selected asset' },
]

/** Index of the first point with t >= time (points sorted ascending). */
export function lowerBound(points: Point[], time: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid][0] < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Points with from <= t <= to. */
export function sliceRange(points: Point[], range: DateRange): Point[] {
  return points.slice(lowerBound(points, range.from), lowerBound(points, range.to + 1))
}

/**
 * Scale a series so its first point equals 100 ("growth of $100").
 * Returns [] for an empty series or a non-positive first value.
 */
export function rebase(points: Point[]): Point[] {
  if (points.length === 0 || !(points[0][1] > 0)) return []
  const base = points[0][1]
  return points.map(([t, v]) => [t, (v / base) * 100])
}

/** Percent change from the first point: 0 at the start, +50 for a 50% gain. */
export function percentChange(points: Point[]): Point[] {
  return rebase(points).map(([t, v]) => [t, v - 100])
}

/**
 * Convert nominal prices to real ones using a monthly price index (CPI), expressed in the money of
 * the index's latest month: real = nominal × (CPI_latest / CPI_at_t). Each point uses the latest
 * CPI value dated on or before it (its own month, or the last published month for recent dates).
 * Points before the index starts are dropped.
 */
export function deflate(points: Point[], cpi: Point[]): Point[] {
  if (cpi.length === 0) return []
  const ref = cpi[cpi.length - 1][1]
  const out: Point[] = []
  let j = -1
  for (const [t, v] of points) {
    while (j + 1 < cpi.length && cpi[j + 1][0] <= t) j++
    if (j < 0) continue
    out.push([t, v * (ref / cpi[j][1])])
  }
  return out
}

/** Resolve a preset to concrete dates for the given assets. Returns null if there's no data. */
export function presetRange(preset: RangePreset, metas: AssetMeta[]): DateRange | null {
  if (metas.length === 0) return null
  const starts = metas.map((m) => parseDate(m.start))
  const ends = metas.map((m) => parseDate(m.end))
  const latestEnd = Math.max(...ends)
  switch (preset) {
    case 'all':
      return { from: Math.min(...starts), to: latestEnd }
    case 'overlap': {
      const from = Math.max(...starts)
      // No common period: fall back to everything rather than an empty chart.
      return from <= Math.min(...ends) ? { from, to: latestEnd } : { from: Math.min(...starts), to: latestEnd }
    }
    default: {
      const years = Number(preset.slice(0, -1))
      return { from: subtractYears(latestEnd, years), to: latestEnd }
    }
  }
}

export interface RangeSummary {
  firstDate: number
  lastDate: number
  firstValue: number
  lastValue: number
  /** price: total % change; rate: change in percentage points */
  change: number
  /** price only: compound annual growth rate in %, null if the span is under ~3 months */
  annualized: number | null
  /** price only: largest peak-to-trough decline in %, as a negative number */
  maxDrawdown: number | null
}

/** Headline numbers for one asset over the points in range. Null if fewer than 2 points. */
export function summarize(points: Point[], kind: AssetMeta['kind']): RangeSummary | null {
  if (points.length < 2) return null
  const [firstDate, firstValue] = points[0]
  const [lastDate, lastValue] = points[points.length - 1]

  if (kind === 'rate') {
    return { firstDate, lastDate, firstValue, lastValue, change: lastValue - firstValue, annualized: null, maxDrawdown: null }
  }

  const years = (lastDate - firstDate) / YEAR_MS
  const ratio = lastValue / firstValue
  let peak = -Infinity
  let maxDrawdown = 0
  for (const [, v] of points) {
    if (v > peak) peak = v
    maxDrawdown = Math.min(maxDrawdown, v / peak - 1)
  }
  return {
    firstDate,
    lastDate,
    firstValue,
    lastValue,
    change: (ratio - 1) * 100,
    annualized: years >= 0.25 ? (Math.pow(ratio, 1 / years) - 1) * 100 : null,
    maxDrawdown: maxDrawdown * 100,
  }
}
