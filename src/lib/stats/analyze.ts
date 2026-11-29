import type { AssetSeries } from '../../data/types'
import { type DateRange, sliceRange } from '../transform'
import {
  correlationCI,
  correlationPValue,
  describeStrength,
  type LagPoint,
  laggedCorrelation,
  pearson,
  type Regression,
  regress,
  rollingCorrelation,
  spearman,
  type Strength,
} from './correlation'
import { type AlignedReturns, alignedReturns, effectiveFrequency, type Frequency } from './series'
import type { Point } from '../../data/types'

/** Fewer paired returns than this and the numbers are too noisy to show. */
export const MIN_OBSERVATIONS = 10

/**
 * Default rolling window per frequency: about one year for daily/weekly/monthly data. Quarterly and
 * annual data would have too few points in a year, so they use 3 and 10 years.
 */
export const ROLLING_WINDOW: Record<Frequency, number> = { daily: 252, weekly: 52, monthly: 12, quarterly: 12, annual: 10 }

/** Default lag range per frequency for the lead/lag chart. */
export const MAX_LAG: Record<Frequency, number> = { daily: 20, weekly: 12, monthly: 12, quarterly: 8, annual: 5 }

export interface PairStats {
  n: number
  pearson: number
  spearman: number
  r2: number
  pValue: number
  ci: [number, number] | null
  strength: Strength
  /** b's returns regressed on a's: how much b moves per 1-unit move in a. */
  regression: Regression | null
}

export interface PairAnalysis extends PairStats {
  frequency: Frequency
  returns: AlignedReturns
  rolling: Point[]
  rollingWindow: number
  lags: LagPoint[]
}

/** Correlation statistics for two already-paired return series. Null if too few observations. */
export function pairStats(x: number[], y: number[]): PairStats | null {
  const n = x.length
  if (n < MIN_OBSERVATIONS) return null
  const r = pearson(x, y)
  if (!Number.isFinite(r)) return null
  return {
    n,
    pearson: r,
    spearman: spearman(x, y),
    r2: r * r,
    pValue: correlationPValue(r, n),
    ci: correlationCI(r, n),
    strength: describeStrength(r),
    regression: regress(x, y),
  }
}

/** Returns for a pair over a date range at a frequency. */
export function pairReturns(a: AssetSeries, b: AssetSeries, range: DateRange, freq: Frequency): AlignedReturns {
  return alignedReturns(
    sliceRange(a.points, range),
    a.meta.kind,
    sliceRange(b.points, range),
    b.meta.kind,
    freq,
  )
}

/** Everything the pair detail view needs. Null if the pair has too little overlapping data. */
export function analyzePair(
  a: AssetSeries,
  b: AssetSeries,
  range: DateRange,
  freq: Frequency,
  rollingWindow = ROLLING_WINDOW[freq],
): PairAnalysis | null {
  const ret = pairReturns(a, b, range, freq)
  const stats = pairStats(ret.a, ret.b)
  if (!stats) return null
  return {
    ...stats,
    frequency: freq,
    returns: ret,
    rolling: rollingCorrelation(ret.t, ret.a, ret.b, rollingWindow),
    rollingWindow,
    lags: laggedCorrelation(ret.a, ret.b, MAX_LAG[freq]),
  }
}

export interface MatrixCell {
  r: number
  n: number
  /** Frequency this pair was compared at (may be coarser than requested, see effectiveFrequency). */
  frequency: Frequency
}

/**
 * Pairwise Pearson correlations of returns. Each pair uses its own overlapping periods and its own
 * effective frequency, so cells can rest on different sample sizes (n is reported per cell).
 * cells[i][j] is null if there are too few observations.
 */
export function correlationMatrix(
  series: AssetSeries[],
  range: DateRange,
  requested: Frequency,
): (MatrixCell | null)[][] {
  const m = series.length
  const cells: (MatrixCell | null)[][] = Array.from({ length: m }, () => new Array(m).fill(null))
  for (let i = 0; i < m; i++) {
    for (let j = i; j < m; j++) {
      const frequency = effectiveFrequency(requested, series[i].meta, series[j].meta)
      const ret = pairReturns(series[i], series[j], range, frequency)
      const n = ret.a.length
      const r = n >= MIN_OBSERVATIONS ? pearson(ret.a, ret.b) : NaN
      const cell = Number.isFinite(r) ? { r, n, frequency } : null
      cells[i][j] = cell
      cells[j][i] = cell
    }
  }
  return cells
}
