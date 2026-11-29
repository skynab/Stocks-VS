/** Plain-English descriptions of correlation results. Pure functions so they can be tested. */
import type { AssetKind } from '../../data/types'
import type { PairAnalysis } from './analyze'
import type { LagPoint } from './correlation'
import type { Frequency } from './series'

const MINUS = '−'

/** +0.42 / −0.83 (typographic minus) */
export function formatR(r: number, digits = 2): string {
  if (!Number.isFinite(r)) return '—'
  const s = Math.abs(r).toFixed(digits)
  if (Number(s) === 0) return s
  return (r < 0 ? MINUS : '+') + s
}

/** "< 0.001" or "0.042" */
export function formatP(p: number): string {
  if (!Number.isFinite(p)) return '—'
  return p < 0.001 ? '< 0.001' : p.toFixed(3)
}

export const SIGNIFICANCE_LEVEL = 0.05

export const PERIOD_NOUN: Record<Frequency, [string, string]> = {
  daily: ['day', 'days'],
  weekly: ['week', 'weeks'],
  monthly: ['month', 'months'],
  quarterly: ['quarter', 'quarters'],
  annual: ['year', 'years'],
}

export const FREQUENCY_ADJECTIVE: Record<Frequency, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Yearly',
}

/** Length of the default rolling window in words (see ROLLING_WINDOW). */
export const ROLLING_LABEL: Record<Frequency, string> = {
  daily: '1-year',
  weekly: '1-year',
  monthly: '1-year',
  quarterly: '3-year',
  annual: '10-year',
}

/** Approximate 95% band for a correlation that is really zero: ±1.96/√n. */
export function noiseBand(n: number): number {
  return 1.96 / Math.sqrt(n)
}

/** Below this many observations, lag correlations are too noisy to call out (e.g. yearly data). */
export const MIN_LAG_OBSERVATIONS = 30

/**
 * The non-zero lag with the strongest correlation, if it stands out: enough observations, beyond
 * the noise band, and stronger than the same-period correlation. Otherwise null.
 */
export function standoutLag(lags: LagPoint[]): LagPoint | null {
  const zero = lags.find((l) => l.lag === 0)
  let best: LagPoint | null = null
  for (const l of lags) {
    if (l.lag === 0 || !Number.isFinite(l.r)) continue
    if (!best || Math.abs(l.r) > Math.abs(best.r)) best = l
  }
  if (!best || best.n < MIN_LAG_OBSERVATIONS || Math.abs(best.r) <= noiseBand(best.n)) return null
  if (zero && Math.abs(best.r) <= Math.abs(zero.r)) return null
  return best
}

interface Names {
  a: string
  b: string
  aKind: AssetKind
  bKind: AssetKind
}

/** Size of the "typical move" used in the beta sentence: 1% for prices, 0.1 points for rates. */
function stepText(kind: AssetKind): { step: number; text: string } {
  return kind === 'price' ? { step: 0.01, text: '1%' } : { step: 0.1, text: '0.1 pts' }
}

function moveText(move: number, kind: AssetKind): string {
  const verb = move >= 0 ? 'rose' : 'fell'
  const size = kind === 'price' ? `${Math.abs(move * 100).toFixed(2)}%` : `${Math.abs(move).toFixed(3)} pts`
  return `${verb} about ${size}`
}

/** A short paragraph explaining the pair's numbers, one sentence per element. */
export function describePair(an: PairAnalysis, names: Names): string[] {
  const { a, b } = names
  const freq = FREQUENCY_ADJECTIVE[an.frequency]
  // Prices have returns; rates (yields, inflation) have changes.
  const what =
    names.aKind === 'price' && names.bKind === 'price'
      ? 'returns of'
      : names.aKind === 'rate' && names.bKind === 'rate'
        ? 'changes in'
        : 'moves in'
  const out: string[] = []

  if (an.strength === 'negligible') {
    out.push(`${freq} ${what} ${a} and ${b} show essentially no correlation (r = ${formatR(an.pearson)}).`)
  } else {
    const dir = an.pearson > 0 ? 'positive' : 'negative'
    const meaning = an.pearson > 0 ? 'they tend to move in the same direction' : 'they tend to move in opposite directions'
    out.push(`${freq} ${what} ${a} and ${b} have a ${an.strength} ${dir} correlation (r = ${formatR(an.pearson)}): ${meaning}.`)
  }

  if (an.regression && an.strength !== 'negligible') {
    const { step, text } = stepText(names.aKind)
    const when = `${an.frequency === 'daily' ? 'on' : 'in'} ${PERIOD_NOUN[an.frequency][1]}`
    out.push(`On average, ${when} when ${a} rose ${text}, ${b} ${moveText(an.regression.beta * step, names.bKind)}.`)
  }

  if (an.pValue < SIGNIFICANCE_LEVEL) {
    out.push(`This is statistically significant (p ${formatP(an.pValue).startsWith('<') ? formatP(an.pValue) : '= ' + formatP(an.pValue)}), so it's unlikely to be chance alone.`)
  } else {
    out.push(`This is not statistically significant (p = ${formatP(an.pValue)}): a correlation this size could easily be chance.`)
  }

  if (an.strength !== 'negligible') {
    out.push(`Movements in one line up with about ${Math.round(an.r2 * 100)}% of the variation in the other (R² = ${an.r2.toFixed(2)}).`)
  }

  if (Math.abs(an.spearman - an.pearson) >= 0.1) {
    const direction = an.spearman < an.pearson ? 'up' : 'down'
    out.push(`The rank-based Spearman correlation (${formatR(an.spearman)}) differs noticeably, which suggests a few extreme periods are pulling the Pearson value ${direction}.`)
  }

  if (an.rolling.length >= 2) {
    const rs = an.rolling.map(([, r]) => r)
    const lo = Math.min(...rs)
    const hi = Math.max(...rs)
    const span = `${formatR(lo)} to ${formatR(hi)}`
    if (lo < -0.1 && hi > 0.1) {
      out.push(`The relationship isn't stable: over rolling ${ROLLING_LABEL[an.frequency]} windows it swung from ${span}, sometimes moving together and sometimes apart.`)
    } else if (hi - lo >= 0.3) {
      out.push(`The relationship varied in strength: over rolling ${ROLLING_LABEL[an.frequency]} windows it ranged from ${span}.`)
    } else {
      out.push(`The relationship was fairly stable: over rolling ${ROLLING_LABEL[an.frequency]} windows it stayed between ${span}.`)
    }
  }

  const lag = standoutLag(an.lags)
  if (lag) {
    const [one, many] = PERIOD_NOUN[an.frequency]
    const k = Math.abs(lag.lag)
    const leader = lag.lag > 0 ? a : b
    const follower = lag.lag > 0 ? b : a
    out.push(`${leader}'s moves are followed ${k} ${k === 1 ? one : many} later by ${follower} moves (r = ${formatR(lag.r)}). Treat lead/lag patterns with caution; they often fade.`)
  }

  return out
}
