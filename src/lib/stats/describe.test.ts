import { describe, expect, it } from 'vitest'
import type { AssetMeta } from '../../data/types'
import type { PairAnalysis } from './analyze'
import { describePair, formatP, formatR, noiseBand, standoutLag } from './describe'
import { effectiveFrequency } from './series'

function analysis(over: Partial<PairAnalysis>): PairAnalysis {
  return {
    n: 120,
    pearson: 0.45,
    spearman: 0.42,
    r2: 0.2025,
    pValue: 0.00001,
    ci: [0.3, 0.58],
    strength: 'moderate',
    regression: { beta: 1.5, alpha: 0 },
    frequency: 'monthly',
    returns: { t: [], a: [], b: [] },
    rolling: [
      [1, 0.3],
      [2, 0.5],
    ],
    rollingWindow: 12,
    lags: [
      { lag: -1, r: 0.05, n: 119 },
      { lag: 0, r: 0.45, n: 120 },
      { lag: 1, r: 0.02, n: 119 },
    ],
    ...over,
  }
}

const names = { a: 'S&P 500', b: 'Bitcoin', aKind: 'price', bKind: 'price' } as const

describe('formatting', () => {
  it('formats r with a sign and a real minus', () => {
    expect(formatR(0.4249)).toBe('+0.42')
    expect(formatR(-0.83)).toBe('−0.83')
    expect(formatR(0.001)).toBe('0.00')
    expect(formatR(NaN)).toBe('—')
  })
  it('formats p-values', () => {
    expect(formatP(0.0004)).toBe('< 0.001')
    expect(formatP(0.0421)).toBe('0.042')
  })
})

describe('standoutLag', () => {
  it('ignores lags inside the noise band or weaker than lag 0', () => {
    expect(standoutLag(analysis({}).lags)).toBeNull()
  })
  it('reports a lag that beats lag 0 and the noise band', () => {
    const lags = [
      { lag: 0, r: 0.05, n: 400 },
      { lag: 2, r: 0.3, n: 398 },
    ]
    expect(standoutLag(lags)?.lag).toBe(2)
    expect(noiseBand(400)).toBeCloseTo(0.098, 3)
  })
  it('ignores lags in tiny samples such as yearly data', () => {
    const lags = [
      { lag: 0, r: 0.1, n: 16 },
      { lag: 1, r: -0.63, n: 15 },
    ]
    expect(standoutLag(lags)).toBeNull()
  })
})

describe('describePair', () => {
  it('describes a moderate, significant positive correlation', () => {
    const text = describePair(analysis({}), names).join(' ')
    expect(text).toContain('moderate positive correlation (r = +0.45)')
    expect(text).toContain('when S&P 500 rose 1%, Bitcoin rose about 1.50%')
    expect(text).toContain('statistically significant (p < 0.001)')
    expect(text).toContain('about 20% of the variation')
    expect(text).toContain('fairly stable')
  })

  it('describes a negligible, non-significant correlation without beta or R²', () => {
    const text = describePair(
      analysis({ pearson: 0.03, spearman: 0.02, r2: 0.0009, pValue: 0.7, strength: 'negligible' }),
      names,
    ).join(' ')
    expect(text).toContain('essentially no correlation')
    expect(text).toContain('not statistically significant (p = 0.700)')
    expect(text).not.toContain('On average')
    expect(text).not.toContain('R²')
  })

  it('uses points for rates and flags Spearman disagreement and instability', () => {
    const text = describePair(
      analysis({ pearson: -0.4, spearman: -0.2, strength: 'moderate', regression: { beta: -0.05, alpha: 0 }, rolling: [[1, -0.7], [2, 0.3]] }),
      { a: 'S&P 500', b: '10Y yield', aKind: 'price', bKind: 'rate' },
    ).join(' ')
    expect(text).toContain('Monthly moves in S&P 500 and 10Y yield have a moderate negative correlation')
    expect(text).toContain('10Y yield fell about 0.001 pts')
    expect(text).toContain('Spearman correlation (−0.20) differs noticeably')
    expect(text).toContain("isn't stable: over rolling 1-year windows it swung from −0.70 to +0.30")
  })

  it('distinguishes a consistent but varying relationship from a sign flip', () => {
    const varied = describePair(analysis({ rolling: [[1, -0.92], [2, -0.61]] }), names).join(' ')
    expect(varied).toContain('varied in strength')
    expect(varied).not.toContain("isn't stable")
    const daily = describePair(analysis({ frequency: 'daily' }), names).join(' ')
    expect(daily).toContain('on days when S&P 500 rose 1%')
  })
})

describe('effectiveFrequency', () => {
  const meta = (frequency: AssetMeta['frequency']) => ({ frequency }) as AssetMeta
  it('coarsens to the least frequent asset', () => {
    expect(effectiveFrequency('daily', meta('daily'), meta('daily'))).toBe('daily')
    expect(effectiveFrequency('daily', meta('daily'), meta('monthly'))).toBe('monthly')
    expect(effectiveFrequency('monthly', meta('daily'), meta('daily'))).toBe('monthly')
    expect(effectiveFrequency('weekly', meta('quarterly'), meta('daily'))).toBe('quarterly')
    expect(effectiveFrequency('daily', meta('monthly'), meta('annual'))).toBe('annual')
  })

  it('talks about changes, not returns, for two rates', () => {
    const text = describePair(analysis({}), { a: 'US inflation', b: 'EU inflation', aKind: 'rate', bKind: 'rate' }).join(' ')
    expect(text).toContain('Monthly changes in US inflation and EU inflation')
    expect(text).toContain('when US inflation rose 0.1 pts')
  })

  it('labels the rolling window by frequency', () => {
    const text = describePair(analysis({ frequency: 'annual' }), names).join(' ')
    expect(text).toContain('over rolling 10-year windows')
    expect(text).toContain('in years when S&P 500 rose 1%')
  })
})
