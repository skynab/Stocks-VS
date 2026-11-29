import type { Point } from '../../data/types'
import { studentTTwoSidedP, Z_975 } from './distributions'

/** Pearson correlation of two equal-length arrays. NaN if fewer than 2 points or zero variance. */
export function pearson(x: number[], y: number[]): number {
  const n = x.length
  if (n !== y.length) throw new Error('pearson: arrays differ in length')
  if (n < 2) return NaN
  let mx = 0
  let my = 0
  for (let i = 0; i < n; i++) {
    mx += x[i]
    my += y[i]
  }
  mx /= n
  my /= n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx
    const dy = y[i] - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  if (sxx === 0 || syy === 0) return NaN
  // Clamp: rounding can push |r| a hair past 1.
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)))
}

/** Ranks starting at 1, with ties given the average of the ranks they span. */
export function rank(values: number[]): number[] {
  const idx = values.map((_, i) => i).sort((a, b) => values[a] - values[b])
  const ranks = new Array<number>(values.length)
  let i = 0
  while (i < idx.length) {
    let j = i
    while (j + 1 < idx.length && values[idx[j + 1]] === values[idx[i]]) j++
    const avg = (i + j) / 2 + 1
    for (let k = i; k <= j; k++) ranks[idx[k]] = avg
    i = j + 1
  }
  return ranks
}

/** Spearman rank correlation: Pearson correlation of the ranks. Robust to outliers. */
export function spearman(x: number[], y: number[]): number {
  return pearson(rank(x), rank(y))
}

/** Two-sided p-value for H0: correlation = 0, using the t-test with n - 2 degrees of freedom. */
export function correlationPValue(r: number, n: number): number {
  if (!Number.isFinite(r) || n < 3) return NaN
  if (Math.abs(r) >= 1) return 0
  const df = n - 2
  return studentTTwoSidedP(r * Math.sqrt(df / (1 - r * r)), df)
}

/** 95% confidence interval for a Pearson r via the Fisher z-transform. Needs n >= 4. */
export function correlationCI(r: number, n: number): [number, number] | null {
  if (!Number.isFinite(r) || n < 4) return null
  if (Math.abs(r) >= 1) return [r, r]
  const z = Math.atanh(r)
  const se = 1 / Math.sqrt(n - 3)
  return [Math.tanh(z - Z_975 * se), Math.tanh(z + Z_975 * se)]
}

export interface Regression {
  /** y = alpha + beta * x */
  beta: number
  alpha: number
}

/** Ordinary least squares fit of y on x. For returns, beta = how much y moves per unit move in x. */
export function regress(x: number[], y: number[]): Regression | null {
  const n = x.length
  if (n < 2 || n !== y.length) return null
  let mx = 0
  let my = 0
  for (let i = 0; i < n; i++) {
    mx += x[i]
    my += y[i]
  }
  mx /= n
  my /= n
  let sxy = 0
  let sxx = 0
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my)
    sxx += (x[i] - mx) ** 2
  }
  if (sxx === 0) return null
  const beta = sxy / sxx
  return { beta, alpha: my - beta * mx }
}

/**
 * Correlation over a sliding window of `window` periods. Each output point is dated at the end of
 * its window. Windows with zero variance are skipped.
 */
export function rollingCorrelation(t: number[], x: number[], y: number[], window: number): Point[] {
  const out: Point[] = []
  if (window < 3) return out
  for (let end = window; end <= x.length; end++) {
    const r = pearson(x.slice(end - window, end), y.slice(end - window, end))
    if (Number.isFinite(r)) out.push([t[end - 1], r])
  }
  return out
}

export interface LagPoint {
  /** Positive lag k: x at time t is compared with y at time t + k (x leads y by k periods). */
  lag: number
  r: number
  n: number
}

/** Pearson correlation of x_t with y_{t+lag} for every lag in [-maxLag, maxLag]. */
export function laggedCorrelation(x: number[], y: number[], maxLag: number): LagPoint[] {
  const out: LagPoint[] = []
  const n = x.length
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const xs = lag >= 0 ? x.slice(0, n - lag) : x.slice(-lag)
    const ys = lag >= 0 ? y.slice(lag) : y.slice(0, n + lag)
    if (xs.length >= 3) out.push({ lag, r: pearson(xs, ys), n: xs.length })
  }
  return out
}

export type Strength = 'negligible' | 'weak' | 'moderate' | 'strong' | 'very strong'

/** Conventional verbal label for |r|. The bands are a rule of thumb, not a law. */
export function describeStrength(r: number): Strength {
  const a = Math.abs(r)
  if (a < 0.1) return 'negligible'
  if (a < 0.3) return 'weak'
  if (a < 0.5) return 'moderate'
  if (a < 0.7) return 'strong'
  return 'very strong'
}
