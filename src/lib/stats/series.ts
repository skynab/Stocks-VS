/**
 * Turning two price histories into comparable return series:
 *   1. resample both to a common frequency (last value in each period),
 *   2. keep only the periods both have (inner join),
 *   3. take period-over-period returns of the aligned levels.
 *
 * Returns are computed AFTER alignment so each pair of returns covers exactly the same interval,
 * even when one series has gaps.
 */
import type { AssetKind, AssetMeta, Point } from '../../data/types'

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual'

/** Frequencies offered in the "Compare returns" control. Quarterly and annual are only used when an asset's own data is that coarse. */
export const FREQUENCIES: { id: Frequency; label: string }[] = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
]

const DAY_MS = 86_400_000

const ORDER: Frequency[] = ['daily', 'weekly', 'monthly', 'quarterly', 'annual']

/** The analysis frequency an asset's native data frequency supports. */
export function nativeFrequency(freq: AssetMeta['frequency']): Frequency {
  return freq
}

/**
 * The frequency a pair is actually compared at: the requested one, coarsened to the least frequent
 * of the two assets. Comparing daily S&P returns to monthly home prices would otherwise pair one
 * day of stock movement with a month of housing movement.
 */
export function effectiveFrequency(requested: Frequency, a: AssetMeta, b: AssetMeta): Frequency {
  const idx = Math.max(
    ORDER.indexOf(requested),
    ORDER.indexOf(nativeFrequency(a.frequency)),
    ORDER.indexOf(nativeFrequency(b.frequency)),
  )
  return ORDER[idx]
}

/** Key identifying the period a UTC timestamp falls in: the day, the Monday of its week, or the first day of its month, quarter or year. */
export function periodKey(t: number, freq: Frequency): number {
  switch (freq) {
    case 'daily':
      return Math.floor(t / DAY_MS) * DAY_MS
    case 'weekly': {
      const day = Math.floor(t / DAY_MS) * DAY_MS
      const dow = new Date(day).getUTCDay() // 0 = Sunday
      return day - ((dow + 6) % 7) * DAY_MS // weeks run Monday-Sunday
    }
    case 'monthly': {
      const d = new Date(t)
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
    }
    case 'quarterly': {
      const d = new Date(t)
      return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1)
    }
    case 'annual':
      return Date.UTC(new Date(t).getUTCFullYear(), 0, 1)
  }
}

/** Last observation in each period, keyed by periodKey. Input must be sorted ascending. */
export function resample(points: Point[], freq: Frequency): Point[] {
  if (freq === 'daily') return points
  const out: Point[] = []
  for (const [t, v] of points) {
    const k = periodKey(t, freq)
    if (out.length > 0 && out[out.length - 1][0] === k) out[out.length - 1][1] = v
    else out.push([k, v])
  }
  return out
}

export interface Aligned {
  t: number[]
  a: number[]
  b: number[]
}

/** Inner join of two sorted series on timestamp. */
export function align(a: Point[], b: Point[]): Aligned {
  const out: Aligned = { t: [], a: [], b: [] }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const ta = a[i][0]
    const tb = b[j][0]
    if (ta === tb) {
      out.t.push(ta)
      out.a.push(a[i][1])
      out.b.push(b[j][1])
      i++
      j++
    } else if (ta < tb) i++
    else j++
  }
  return out
}

/**
 * Period-over-period returns. Prices use log returns ln(v_t / v_{t-1}); rates (yields) use the
 * change in the rate, since a yield going from 1% to 2% is not a "100% return".
 */
export function returns(values: number[], kind: AssetKind): number[] {
  const out = new Array<number>(Math.max(0, values.length - 1))
  for (let i = 1; i < values.length; i++) {
    out[i - 1] = kind === 'price' ? Math.log(values[i] / values[i - 1]) : values[i] - values[i - 1]
  }
  return out
}

export interface AlignedReturns {
  /** End date of each return period. */
  t: number[]
  a: number[]
  b: number[]
}

/** Resample, align and difference two level series into paired returns. */
export function alignedReturns(
  a: Point[],
  aKind: AssetKind,
  b: Point[],
  bKind: AssetKind,
  freq: Frequency,
): AlignedReturns {
  const lv = align(resample(a, freq), resample(b, freq))
  return { t: lv.t.slice(1), a: returns(lv.a, aKind), b: returns(lv.b, bKind) }
}
