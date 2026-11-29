import { useMemo } from 'react'
import type { AssetSeries } from '../data/types'
import { formatPeriod } from '../lib/dates'
import { analyzePair } from '../lib/stats/analyze'
import {
  describePair,
  FREQUENCY_ADJECTIVE,
  formatP,
  formatR,
  PERIOD_NOUN,
  ROLLING_LABEL,
  SIGNIFICANCE_LEVEL,
} from '../lib/stats/describe'
import { effectiveFrequency, type Frequency, nativeFrequency } from '../lib/stats/series'
import type { ThemeColors } from '../lib/theme'
import type { DateRange } from '../lib/transform'
import { buildTimeSeriesOption } from './chartOptions'
import { EChart } from './EChart'
import { lagOption, scatterOption } from './pairCharts'

interface Props {
  a: AssetSeries
  b: AssetSeries
  options: { id: string; name: string }[]
  range: DateRange
  frequency: Frequency
  colors: ThemeColors
  wide: boolean
  onChange: (a: string, b: string) => void
  onRangeSelect?: (r: DateRange) => void
}

/** Full breakdown for one pair: headline stats, explanation, scatter, rolling and lag charts. */
export function PairDetail({ a, b, options, range, frequency, colors, wide, onChange, onRangeSelect }: Props) {
  const freq = effectiveFrequency(frequency, a.meta, b.meta)
  const an = useMemo(() => analyzePair(a, b, range, freq), [a, b, range, freq])
  const names = { a: a.meta.short, b: b.meta.short, aKind: a.meta.kind, bKind: b.meta.kind }
  const pointColor = colors.series[0]

  const charts = useMemo(() => {
    if (!an) return null
    const args = {
      an,
      aName: a.meta.short,
      bName: b.meta.short,
      aKind: a.meta.kind,
      bKind: b.meta.kind,
      colors,
      pointColor,
    }
    return {
      scatter: scatterOption(args),
      lag: lagOption(args),
      rolling: buildTimeSeriesOption({
        series: [
          {
            id: 'rolling',
            name: `${ROLLING_LABEL[freq]} correlation`,
            color: pointColor,
            data: an.rolling.map(([t, r]) => [t, r, r]),
          },
        ],
        range,
        colors,
        yMin: -1,
        yMax: 1,
        referenceY: 0,
        formatY: (v) => formatR(v, 1),
        formatTooltipValue: (v) => formatR(v),
      }),
    }
  }, [an, a.meta, b.meta, colors, pointColor, range, freq])

  const select = (
    <div className="pair-select">
      <label>
        <span className="visually-hidden">First asset</span>
        <select value={a.meta.id} onChange={(e) => onChange(e.target.value, b.meta.id)}>
          {options.map((o) => (
            <option key={o.id} value={o.id} disabled={o.id === b.meta.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="swap" onClick={() => onChange(b.meta.id, a.meta.id)} title="Swap the two assets">
        ⇄<span className="visually-hidden">Swap</span>
      </button>
      <label>
        <span className="visually-hidden">Second asset</span>
        <select value={b.meta.id} onChange={(e) => onChange(a.meta.id, e.target.value)}>
          {options.map((o) => (
            <option key={o.id} value={o.id} disabled={o.id === a.meta.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )

  if (!an || !charts) {
    return (
      <section className="card">
        <div className="card-head">
          <h2>Pair details</h2>
          {select}
        </div>
        <p className="muted">
          {a.meta.short} and {b.meta.short} don't have enough overlapping {freq} data in this range. Try a longer range.
        </p>
      </section>
    )
  }

  const first = an.returns.t[0]
  const last = an.returns.t[an.returns.t.length - 1]
  const significant = an.pValue < SIGNIFICANCE_LEVEL
  const coarsened = freq !== frequency

  return (
    <section className="card pair">
      <div className="card-head pair-head">
        <div>
          <h2>Pair details</h2>
          <p className="muted">
            {FREQUENCY_ADJECTIVE[freq]} returns, {formatPeriod(first, freq)} – {formatPeriod(last, freq)}
            {coarsened &&
              ` (${frequency} isn't available: ${
                [a, b].find((s) => nativeFrequency(s.meta.frequency) === freq)?.meta.short
              } data is ${freq})`}
          </p>
        </div>
        {select}
      </div>

      <div className="stat-tiles">
        <div className="stat">
          <span className="stat-label">Correlation (Pearson r)</span>
          <span className="stat-value">{formatR(an.pearson)}</span>
          <span className="stat-note">
            {an.strength} {an.strength !== 'negligible' && (an.pearson > 0 ? 'positive' : 'negative')}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">95% range</span>
          <span className="stat-value stat-value-sm">
            {an.ci ? `${formatR(an.ci[0])} to ${formatR(an.ci[1])}` : '—'}
          </span>
          <span className="stat-note">plausible values of r</span>
        </div>
        <div className="stat">
          <span className="stat-label">Spearman ρ</span>
          <span className="stat-value">{formatR(an.spearman)}</span>
          <span className="stat-note">rank-based, resists outliers</span>
        </div>
        <div className="stat">
          <span className="stat-label">R²</span>
          <span className="stat-value">{an.r2.toFixed(2)}</span>
          <span className="stat-note">share of variation in common</span>
        </div>
        <div className="stat">
          <span className="stat-label">p-value</span>
          <span className="stat-value">{formatP(an.pValue)}</span>
          <span className="stat-note">{significant ? 'significant at 5%' : 'not significant'}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Observations</span>
          <span className="stat-value">{an.n.toLocaleString('en-US')}</span>
          <span className="stat-note">paired {freq} returns</span>
        </div>
      </div>

      <div className="explain">
        {describePair(an, names).map((s, i) => (
          <p key={i}>{s}</p>
        ))}
        <p className="muted">
          Correlation measures how two assets move together, not whether one causes the other.
        </p>
      </div>

      <div className="pair-grid">
        <div>
          <h3>Returns, {freq}</h3>
          <p className="muted small">Each dot is one {PERIOD_NOUN[freq][0]}. The line is the best fit.</p>
          <EChart
            option={charts.scatter}
            height={wide ? 360 : 300}
            ariaLabel={`Scatter plot of ${names.a} versus ${names.b} ${freq} returns`}
          />
        </div>
        <div>
          <h3>Lead / lag</h3>
          <p className="muted small">
            Correlation when one asset's returns are shifted. Bars inside the gray band are within normal noise.
          </p>
          <EChart
            option={charts.lag}
            height={wide ? 360 : 300}
            ariaLabel={`Lagged correlation of ${names.a} and ${names.b}`}
          />
        </div>
      </div>

      <div className="pair-rolling">
        <h3>Correlation over time</h3>
        <p className="muted small">
          Correlation over the trailing {an.rollingWindow} {freq === 'daily' ? 'trading days' : PERIOD_NOUN[freq][1]} ({ROLLING_LABEL[freq]} window) at each date.
        </p>
        {an.rolling.length > 0 ? (
          <EChart
            option={charts.rolling}
            height={wide ? 240 : 200}
            ariaLabel={`Rolling one-year correlation of ${names.a} and ${names.b}`}
            onRangeSelect={onRangeSelect}
          />
        ) : (
          <p className="muted">Not enough data for a {ROLLING_LABEL[freq]} window in this range.</p>
        )}
      </div>
    </section>
  )
}
