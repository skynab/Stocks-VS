import { describe, expect, it } from 'vitest'
import type { Point } from '../data/types'
import { parseDate } from './dates'
import { deflate } from './transform'
import { DEFAULT_STATE, parseState, serializeState, type ViewState } from './urlState'

describe('URL state', () => {
  it('writes nothing for the defaults and reads defaults from an empty query', () => {
    expect(serializeState(DEFAULT_STATE)).toBe('')
    expect(parseState('')).toEqual(DEFAULT_STATE)
  })

  it('round-trips every setting', () => {
    const s: ViewState = {
      assets: ['sp500', 'treasury_10y'],
      preset: 'custom',
      custom: { from: parseDate('2008-01-01'), to: parseDate('2012-12-31') },
      mode: 'percent',
      logScale: false,
      frequency: 'daily',
      pair: ['treasury_10y', 'sp500'],
      real: true,
    }
    const q = serializeState(s)
    expect(q).toBe('a=sp500,treasury_10y&range=2008-01-01_2012-12-31&mode=pct&log=0&freq=daily&pair=treasury_10y,sp500&real=1')
    expect(parseState('?' + q)).toEqual(s)
  })

  it('reads presets', () => {
    expect(parseState('?range=10Y').preset).toBe('10Y')
  })

  it('ignores junk and invalid values', () => {
    const s = parseState('?a=sp500,<script>,gold,gold&range=2020-01-01_2010-01-01&freq=hourly&pair=sp500&mode=x')
    expect(s.assets).toEqual(['sp500', 'gold'])
    expect(s.preset).toBe('overlap')
    expect(s.custom).toBeNull()
    expect(s.frequency).toBe('monthly')
    expect(s.pair).toBeNull()
    expect(s.mode).toBe('rebased')
  })

  it('allows an empty asset list', () => {
    expect(parseState('?a=').assets).toEqual([])
  })
})

describe('deflate', () => {
  const d = parseDate
  const cpi: Point[] = [
    [d('2020-01-01'), 100],
    [d('2020-02-01'), 110],
  ]

  it('expresses prices in the latest CPI month and drops points before CPI starts', () => {
    const prices: Point[] = [
      [d('2019-12-31'), 50], // before CPI: dropped
      [d('2020-01-15'), 100], // Jan CPI 100 -> 100 * 110/100
      [d('2020-02-10'), 110], // Feb CPI 110 -> unchanged
      [d('2020-03-05'), 121], // after last CPI: uses Feb
    ]
    const out = deflate(prices, cpi)
    expect(out.map(([t]) => t)).toEqual([d('2020-01-15'), d('2020-02-10'), d('2020-03-05')])
    expect(out[0][1]).toBeCloseTo(110, 10)
    expect(out[1][1]).toBeCloseTo(110, 10)
    expect(out[2][1]).toBeCloseTo(121, 10)
  })

  it('returns [] without CPI data', () => {
    expect(deflate([[0, 1]], [])).toEqual([])
  })
})
