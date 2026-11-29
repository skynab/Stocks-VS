import { describe, expect, it } from 'vitest'
import type { AssetMeta, Point } from '../data/types'
import { formatPeriod, parseDate, subtractYears, toIsoDate } from './dates'
import { formatUnitValue } from './format'
import { lowerBound, percentChange, presetRange, rebase, sliceRange, summarize } from './transform'

const d = parseDate
const pts = (...rows: [string, number][]): Point[] => rows.map(([s, v]) => [d(s), v])

function meta(id: string, start: string, end: string): AssetMeta {
  return {
    id, name: id, short: id, category: 'Test', unit: 'usd', kind: 'price', frequency: 'daily', symbol: id,
    source: 'test', sourceLabel: 'Test', sourceUrl: '', updated: '', start, end, count: 0, file: `${id}.json`,
  }
}

describe('dates', () => {
  it('round-trips ISO dates in UTC', () => {
    expect(toIsoDate(d('2024-02-29'))).toBe('2024-02-29')
  })
  it('labels resampled periods', () => {
    expect(formatPeriod(d('2026-07-01'), 'quarterly')).toBe('Q3 2026')
    expect(formatPeriod(d('2024-01-01'), 'annual')).toBe('2024')
    expect(formatPeriod(d('2024-03-01'), 'monthly')).toBe('Mar 2024')
  })
  it('subtracts years and clamps leap days', () => {
    expect(toIsoDate(subtractYears(d('2024-02-29'), 1))).toBe('2023-02-28')
    expect(toIsoDate(subtractYears(d('2026-11-27'), 10))).toBe('2016-11-27')
  })
})

describe('lowerBound / sliceRange', () => {
  const series = pts(['2020-01-01', 1], ['2020-01-02', 2], ['2020-01-05', 3], ['2020-01-06', 4])

  it('finds the first index at or after a time', () => {
    expect(lowerBound(series, d('2019-12-31'))).toBe(0)
    expect(lowerBound(series, d('2020-01-02'))).toBe(1)
    expect(lowerBound(series, d('2020-01-03'))).toBe(2)
    expect(lowerBound(series, d('2021-01-01'))).toBe(4)
  })

  it('includes both endpoints', () => {
    const r = sliceRange(series, { from: d('2020-01-02'), to: d('2020-01-05') })
    expect(r.map((p) => p[1])).toEqual([2, 3])
  })

  it('returns [] when the range misses the data', () => {
    expect(sliceRange(series, { from: d('2021-01-01'), to: d('2021-02-01') })).toEqual([])
  })
})

describe('rebase / percentChange', () => {
  const series = pts(['2020-01-01', 50], ['2020-01-02', 75], ['2020-01-03', 25])

  it('starts at 100 and keeps ratios', () => {
    expect(rebase(series).map((p) => p[1])).toEqual([100, 150, 50])
  })
  it('expresses change from the start in %', () => {
    expect(percentChange(series).map((p) => p[1])).toEqual([0, 50, -50])
  })
  it('handles empty and non-positive starts', () => {
    expect(rebase([])).toEqual([])
    expect(rebase(pts(['2020-01-01', 0], ['2020-01-02', 5]))).toEqual([])
  })
})

describe('presetRange', () => {
  const metas = [meta('a', '1990-01-01', '2026-11-27'), meta('b', '2015-02-01', '2026-11-28')]

  it('overlap starts at the latest start and ends at the latest end', () => {
    const r = presetRange('overlap', metas)!
    expect(toIsoDate(r.from)).toBe('2015-02-01')
    expect(toIsoDate(r.to)).toBe('2026-11-28')
  })
  it('all covers everything', () => {
    expect(toIsoDate(presetRange('all', metas)!.from)).toBe('1990-01-01')
  })
  it('N-year presets count back from the latest end', () => {
    expect(toIsoDate(presetRange('5Y', metas)!.from)).toBe('2021-11-28')
  })
  it('falls back to all when assets never overlap', () => {
    const r = presetRange('overlap', [meta('a', '1990-01-01', '2000-01-01'), meta('b', '2010-01-01', '2020-01-01')])!
    expect(toIsoDate(r.from)).toBe('1990-01-01')
  })
  it('returns null with no assets', () => {
    expect(presetRange('all', [])).toBeNull()
  })
})

describe('summarize', () => {
  it('computes change, CAGR and max drawdown for prices', () => {
    // Doubles over exactly 2 years with a 50% dip in between.
    const s = summarize(pts(['2020-01-01', 100], ['2020-06-01', 120], ['2021-01-01', 60], ['2022-01-01', 200]), 'price')!
    expect(s.change).toBeCloseTo(100)
    expect(s.annualized).toBeCloseTo(41.4, 0) // sqrt(2) - 1, give or take leap-day length
    expect(s.maxDrawdown).toBeCloseTo(-50)
  })
  it('reports rate changes in points without CAGR', () => {
    const s = summarize(pts(['2020-01-01', 1.5], ['2021-01-01', 4.25]), 'rate')!
    expect(s.change).toBeCloseTo(2.75)
    expect(s.annualized).toBeNull()
    expect(s.maxDrawdown).toBeNull()
  })
  it('skips CAGR for very short spans and needs 2 points', () => {
    expect(summarize(pts(['2020-01-01', 1], ['2020-01-15', 2]), 'price')!.annualized).toBeNull()
    expect(summarize(pts(['2020-01-01', 1]), 'price')).toBeNull()
  })
})

describe('formatUnitValue for currencies', () => {
  it('shows 4 decimals for normal rates and 4 significant digits for tiny ones', () => {
    expect(formatUnitValue(1.0981, 'usd_fx')).toBe('$1.0981')
    expect(formatUnitValue(0.00629882, 'usd_fx')).toBe('$0.006299')
    expect(formatUnitValue(0.149768, 'usd_fx')).toBe('$0.1498')
    expect(formatUnitValue(22939, 'eur')).toBe('€22,939')
    expect(formatUnitValue(0.18783, 'usd')).toBe('$0.1878')
    expect(formatUnitValue(59203.32, 'usd')).toBe('$59,203')
  })
})
