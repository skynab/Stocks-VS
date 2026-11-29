import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AssetKind, AssetMeta, AssetSeries, Point } from '../../data/types'
import { parseDate, toIsoDate } from '../dates'
import { analyzePair, correlationMatrix, MAX_LAG, MIN_OBSERVATIONS, pairStats, ROLLING_WINDOW } from './analyze'
import {
  correlationCI,
  correlationPValue,
  describeStrength,
  laggedCorrelation,
  pearson,
  rank,
  regress,
  rollingCorrelation,
  spearman,
} from './correlation'
import { incompleteBeta, logGamma, studentTTwoSidedP } from './distributions'
import { align, alignedReturns, type Frequency, periodKey, resample, returns } from './series'

// ---------------------------------------------------------------------------------------------
// Reference values from scripts/stats_reference.py (pandas + scipy), on frozen input prices.
// ---------------------------------------------------------------------------------------------

interface RefCase {
  a: string
  b: string
  frequency: Frequency
  from: string
  to: string
  n: number
  firstReturn: number
  lastReturn: number
  pearson: number
  pearsonP: number
  ci: [number, number]
  spearman: number
  spearmanP: number
  beta: number
  alpha: number
  rollingWindow: number
  rolling: number[]
  lags: { lag: number; r: number; n: number }[]
}

interface Reference {
  inputs: Record<string, { kind: AssetKind; series: [string, number][] }>
  cases: RefCase[]
  distributions: {
    studentTTwoSided: { t: number; df: number; p: number }[]
    incompleteBeta: { x: number; a: number; b: number; value: number }[]
  }
}

const ref = JSON.parse(
  readFileSync(new URL('./__fixtures__/reference.json', import.meta.url), 'utf-8'),
) as Reference

function asSeries(id: string): AssetSeries {
  const input = ref.inputs[id]
  const meta = { id, name: id, short: id, kind: input.kind } as AssetMeta
  return { meta, points: input.series.map(([d, v]): Point => [parseDate(d), v]) }
}

/** Relative tolerance check that also works for tiny p-values. */
function expectClose(actual: number, expected: number, rel = 1e-9, abs = 1e-12) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.max(abs, rel * Math.abs(expected)))
}

describe('matches pandas/scipy on real data', () => {
  for (const c of ref.cases) {
    describe(`${c.a} vs ${c.b}, ${c.frequency}, ${c.from}..${c.to}`, () => {
      const range = { from: parseDate(c.from), to: parseDate(c.to) }
      const result = analyzePair(asSeries(c.a), asSeries(c.b), range, c.frequency)!

      it('aligns and differences to the same returns', () => {
        expect(result).not.toBeNull()
        expect(result.n).toBe(c.n)
        expectClose(result.returns.a[0], c.firstReturn)
        expectClose(result.returns.a[result.n - 1], c.lastReturn)
      })

      it('computes Pearson, Spearman, p-values and the CI', () => {
        expectClose(result.pearson, c.pearson)
        expectClose(result.spearman, c.spearman)
        expectClose(result.pValue, c.pearsonP, 1e-7, 1e-300)
        expectClose(correlationPValue(result.spearman, result.n), c.spearmanP, 1e-7, 1e-300)
        expectClose(result.ci![0], c.ci[0])
        expectClose(result.ci![1], c.ci[1])
      })

      it('fits the same regression line', () => {
        expectClose(result.regression!.beta, c.beta)
        expectClose(result.regression!.alpha, c.alpha, 1e-7, 1e-12)
      })

      it('computes the same rolling correlation', () => {
        expect(result.rollingWindow).toBe(c.rollingWindow)
        expect(result.rolling.length).toBe(c.rolling.length)
        result.rolling.forEach(([, r], i) => expectClose(r, c.rolling[i], 1e-8, 1e-10))
      })

      it('computes the same lagged correlations', () => {
        expect(result.lags.length).toBe(2 * MAX_LAG[c.frequency] + 1)
        result.lags.forEach((l, i) => {
          expect(l.lag).toBe(c.lags[i].lag)
          expect(l.n).toBe(c.lags[i].n)
          expectClose(l.r, c.lags[i].r)
        })
      })
    })
  }

  it('reproduces scipy Student t p-values', () => {
    for (const { t, df, p } of ref.distributions.studentTTwoSided) expectClose(studentTTwoSidedP(t, df), p, 1e-9, 1e-300)
  })

  it('reproduces scipy betainc', () => {
    for (const { x, a, b, value } of ref.distributions.incompleteBeta) expectClose(incompleteBeta(x, a, b), value, 1e-10)
  })
})

// ---------------------------------------------------------------------------------------------
// Small hand-checkable cases
// ---------------------------------------------------------------------------------------------

const d = parseDate
const pts = (...rows: [string, number][]): Point[] => rows.map(([s, v]) => [d(s), v])

describe('periodKey / resample', () => {
  it('maps dates to Monday-start weeks and calendar months', () => {
    expect(toIsoDate(periodKey(d('2024-03-17'), 'weekly'))).toBe('2024-03-11') // Sunday -> previous Monday
    expect(toIsoDate(periodKey(d('2024-03-18'), 'weekly'))).toBe('2024-03-18') // Monday -> itself
    expect(toIsoDate(periodKey(d('2024-03-31'), 'monthly'))).toBe('2024-03-01')
    expect(toIsoDate(periodKey(d('2024-08-15'), 'quarterly'))).toBe('2024-07-01')
    expect(toIsoDate(periodKey(d('2024-12-31'), 'annual'))).toBe('2024-01-01')
  })

  it('keeps the last value in each period', () => {
    const s = pts(['2024-01-02', 1], ['2024-01-31', 2], ['2024-02-01', 3], ['2024-02-29', 4], ['2024-04-05', 5])
    expect(resample(s, 'monthly').map(([t, v]) => [toIsoDate(t), v])).toEqual([
      ['2024-01-01', 2],
      ['2024-02-01', 4],
      ['2024-04-01', 5],
    ])
  })

  it('does not mutate its input', () => {
    const s = pts(['2024-01-02', 1], ['2024-01-03', 2])
    resample(s, 'weekly')
    expect(s[0][1]).toBe(1)
  })
})

describe('align / returns', () => {
  it('inner-joins on dates', () => {
    const a = pts(['2024-01-01', 1], ['2024-01-02', 2], ['2024-01-04', 4])
    const b = pts(['2024-01-02', 20], ['2024-01-03', 30], ['2024-01-04', 40])
    expect(align(a, b)).toEqual({ t: [d('2024-01-02'), d('2024-01-04')], a: [2, 4], b: [20, 40] })
  })

  it('uses log returns for prices and differences for rates', () => {
    expect(returns([100, 110, 99], 'price')).toEqual([Math.log(1.1), Math.log(0.9)])
    expect(returns([1.5, 2.0, 1.75], 'rate')).toEqual([0.5, -0.25])
  })

  it('computes returns after alignment so both cover the same interval', () => {
    // b is missing Jan 2: a's return must then span Jan 1 -> Jan 3, like b's.
    const a = pts(['2024-01-01', 100], ['2024-01-02', 200], ['2024-01-03', 110])
    const b = pts(['2024-01-01', 50], ['2024-01-03', 55])
    const r = alignedReturns(a, 'price', b, 'price', 'daily')
    expect(r.t).toEqual([d('2024-01-03')])
    expect(r.a[0]).toBeCloseTo(Math.log(1.1), 12)
    expect(r.b[0]).toBeCloseTo(Math.log(1.1), 12)
  })
})

describe('correlation basics', () => {
  it('is +1 / -1 for perfect linear relationships and NaN with no variance', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBe(1)
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBe(-1)
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNaN()
    expect(pearson([1], [1])).toBeNaN()
  })

  it('ranks ties by their average rank', () => {
    expect(rank([10, 20, 20, 5])).toEqual([2, 3.5, 3.5, 1])
  })

  it('Spearman sees monotonic but non-linear relationships as perfect', () => {
    const x = [1, 2, 3, 4, 5]
    expect(spearman(x, x.map((v) => v ** 3))).toBeCloseTo(1, 12)
    expect(pearson(x, x.map((v) => v ** 3))).toBeLessThan(1)
  })

  it('handles p-value and CI edge cases', () => {
    expect(correlationPValue(0, 100)).toBeCloseTo(1, 12)
    expect(correlationPValue(1, 100)).toBe(0)
    expect(correlationPValue(0.5, 2)).toBeNaN()
    expect(correlationCI(0.5, 3)).toBeNull()
    const [lo, hi] = correlationCI(0.5, 100)!
    expect(lo).toBeLessThan(0.5)
    expect(hi).toBeGreaterThan(0.5)
  })

  it('regression recovers slope and intercept', () => {
    const r = regress([0, 1, 2, 3], [1, 3, 5, 7])!
    expect(r.beta).toBeCloseTo(2, 12)
    expect(r.alpha).toBeCloseTo(1, 12)
    expect(regress([1, 1], [1, 2])).toBeNull()
  })

  it('labels strength by |r|', () => {
    expect(describeStrength(0.05)).toBe('negligible')
    expect(describeStrength(-0.25)).toBe('weak')
    expect(describeStrength(0.45)).toBe('moderate')
    expect(describeStrength(-0.6)).toBe('strong')
    expect(describeStrength(0.95)).toBe('very strong')
  })

  it('logGamma matches known values', () => {
    expect(logGamma(1)).toBeCloseTo(0, 12)
    expect(logGamma(5)).toBeCloseTo(Math.log(24), 12)
    expect(logGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 12)
  })
})

describe('rolling and lagged correlation', () => {
  it('rolling windows are dated at their end and skip flat windows', () => {
    const t = [1, 2, 3, 4, 5]
    const out = rollingCorrelation(t, [1, 2, 3, 3, 3], [1, 2, 3, 4, 5], 3)
    // Windows: x=[1,2,3] (r=1), x=[2,3,3] (r=√3/2), x=[3,3,3] is flat and dropped.
    expect(out.map(([t]) => t)).toEqual([3, 4])
    expect(out[0][1]).toBeCloseTo(1, 12)
    expect(out[1][1]).toBeCloseTo(Math.sqrt(3) / 2, 12)
  })

  it('finds the lag at which x leads y', () => {
    // y is x shifted forward by 2 periods: y[t+2] = x[t].
    const x = Array.from({ length: 60 }, (_, i) => Math.sin(i * 1.7) + Math.cos(i * 0.3))
    const y = [0, 0, ...x.slice(0, -2)]
    const lags = laggedCorrelation(x, y, 4)
    const best = lags.reduce((m, l) => (l.r > m.r ? l : m))
    expect(best.lag).toBe(2)
    expect(best.r).toBeCloseTo(1, 12)
  })
})

describe('analyze helpers', () => {
  it('needs a minimum number of observations', () => {
    const x = Array.from({ length: MIN_OBSERVATIONS - 1 }, (_, i) => i)
    expect(pairStats(x, x)).toBeNull()
  })

  it('builds a symmetric matrix with 1 on the diagonal', () => {
    const series = ['sp500', 'gold', 'bitcoin'].map(asSeries)
    const range = { from: d('2021-01-01'), to: d('2025-12-31') }
    const m = correlationMatrix(series, range, 'monthly')
    for (let i = 0; i < 3; i++) {
      expect(m[i][i]!.r).toBeCloseTo(1, 12)
      for (let j = 0; j < 3; j++) expect(m[i][j]).toEqual(m[j][i])
    }
  })

  it('uses about a year for the default rolling window, longer for sparse data', () => {
    expect(ROLLING_WINDOW).toEqual({ daily: 252, weekly: 52, monthly: 12, quarterly: 12, annual: 10 })
  })

  it('compares yearly data year over year', () => {
    // Daily prices vs a yearly series: annual returns from Dec-31-ish closes, paired by year.
    const daily = asSeries('sp500')
    const yearly: AssetSeries = {
      meta: { id: 'y', name: 'y', short: 'y', kind: 'price', frequency: 'annual' } as AssetMeta,
      points: Array.from({ length: 12 }, (_, i): Point => [d(`${2014 + i}-01-01`), 100 * 1.03 ** i]),
    }
    const ret = alignedReturns(daily.points, 'price', yearly.points, 'price', 'annual')
    expect(ret.t.map((t) => toIsoDate(t))).toEqual(
      Array.from({ length: 9 }, (_, i) => `${2017 + i}-01-01`), // sp500 fixture covers 2016-2025
    )
    ret.b.forEach((r) => expect(r).toBeCloseTo(Math.log(1.03), 12))
  })
})
