import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'
import { AssetPicker } from './components/AssetPicker'
import { buildTimeSeriesOption, type ChartSeries } from './components/chartOptions'
import { CorrelationMatrix } from './components/CorrelationMatrix'
import { type DisplayMode, FrequencyControl, ModeControl, RangeControl } from './components/Controls'
import { EChart } from './components/EChart'
import { PairDetail } from './components/PairDetail'
import { SummaryTable } from './components/SummaryTable'
import { loadManifest, loadSeries } from './data/loader'
import type { AssetMeta, AssetSeries, Manifest } from './data/types'
import { formatDate } from './lib/dates'
import { formatAxisValue, formatPercent, formatUnitValue, formatValue } from './lib/format'
import { initialSelection, type Selection, toggleSelection } from './lib/selection'
import { correlationMatrix } from './lib/stats/analyze'
import { FREQUENCY_ADJECTIVE } from './lib/stats/describe'
import type { Frequency } from './lib/stats/series'
import { SERIES_SLOTS, useThemeColors } from './lib/theme'
import {
  type DateRange,
  percentChange,
  presetRange,
  type RangePreset,
  rebase,
  sliceRange,
} from './lib/transform'
import { useMediaQuery } from './lib/useMediaQuery'

const DEFAULT_ASSETS = ['sp500', 'bitcoin', 'housing', 'gold']
/** Direct end-of-line labels only when they fit: few series and a wide enough chart. */
const MAX_END_LABELS = 4

function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection>(() => initialSelection(DEFAULT_ASSETS))
  const [series, setSeries] = useState<Record<string, AssetSeries>>({})
  const [preset, setPreset] = useState<RangePreset | 'custom'>('overlap')
  const [customRange, setCustomRange] = useState<DateRange | null>(null)
  const [mode, setMode] = useState<DisplayMode>('rebased')
  const [logScale, setLogScale] = useState(true)
  const [frequency, setFrequency] = useState<Frequency>('monthly')
  const [pair, setPair] = useState<[string, string] | null>(null)

  const colors = useThemeColors()
  const wide = useMediaQuery('(min-width: 760px)')
  // Drag-to-zoom would swallow touch scrolling, so it's only offered with a mouse or trackpad.
  const finePointer = useMediaQuery('(pointer: fine)')

  useEffect(() => {
    loadManifest()
      .then(setManifest)
      .catch((e: Error) => setLoadError(e.message))
  }, [])

  const metaById = useMemo(() => new Map(manifest?.assets.map((a) => [a.id, a]) ?? []), [manifest])
  const selectedMetas = useMemo(
    () => selection.map((s) => metaById.get(s.id)).filter((m): m is AssetMeta => !!m),
    [selection, metaById],
  )

  // Load any selected series that isn't in memory yet.
  useEffect(() => {
    const missing = selectedMetas.filter((m) => !series[m.id])
    if (missing.length === 0) return
    let cancelled = false
    Promise.all(missing.map(loadSeries))
      .then((loaded) => {
        if (cancelled) return
        setSeries((prev) => ({ ...prev, ...Object.fromEntries(loaded.map((s) => [s.meta.id, s])) }))
      })
      .catch((e: Error) => !cancelled && setLoadError(e.message))
    return () => {
      cancelled = true
    }
  }, [selectedMetas, series])

  const range = useMemo(
    () => (preset === 'custom' ? customRange : presetRange(preset, selectedMetas)),
    [preset, customRange, selectedMetas],
  )
  const bounds = useMemo(() => presetRange('all', selectedMetas), [selectedMetas])
  const loading = selectedMetas.some((m) => !series[m.id])

  const onToggle = useCallback((id: string) => setSelection((s) => toggleSelection(s, id, SERIES_SLOTS)), [])
  const onPreset = useCallback((p: RangePreset) => setPreset(p), [])
  const onCustomRange = useCallback((r: DateRange) => {
    setCustomRange(r)
    setPreset('custom')
  }, [])
  const dragZoom = finePointer ? onCustomRange : undefined

  // Series ready to draw, in selection order, each with its fixed color.
  const ready = useMemo(
    () =>
      selection
        .map((s) => ({ data: series[s.id], color: colors.series[s.slot] }))
        .filter((r): r is { data: AssetSeries; color: string } => !!r.data),
    [selection, series, colors],
  )
  const priceRows = useMemo(() => ready.filter((r) => r.data.meta.kind === 'price'), [ready])
  const rateRows = useMemo(() => ready.filter((r) => r.data.meta.kind === 'rate'), [ready])

  const priceOption = useMemo(() => {
    if (!range || priceRows.length === 0) return null
    const transform = mode === 'rebased' ? rebase : percentChange
    const chartSeries: ChartSeries[] = priceRows.map(({ data, color }) => {
      const raw = sliceRange(data.points, range)
      const plotted = transform(raw)
      return {
        id: data.meta.id,
        name: data.meta.short,
        color,
        data: plotted.map(([t, v], i) => [t, v, raw[i][1]]),
        formatRaw: (v: number) => formatUnitValue(v, data.meta.unit),
      }
    })
    const endLabels = wide && chartSeries.length <= MAX_END_LABELS
    return buildTimeSeriesOption({
      series: chartSeries,
      range,
      colors,
      logScale: mode === 'rebased' && logScale,
      endLabels,
      referenceY: mode === 'rebased' ? 100 : 0,
      formatY: mode === 'rebased' ? formatAxisValue : (v) => formatPercent(v, 0),
      formatTooltipValue: mode === 'rebased' ? formatValue : (v) => formatPercent(v),
    })
  }, [priceRows, range, mode, logScale, colors, wide])

  // The pair shown in detail: the user's pick if both assets are still loaded, else the first two.
  const activePair = useMemo((): [AssetSeries, AssetSeries] | null => {
    const byId = new Map(ready.map((r) => [r.data.meta.id, r.data]))
    if (pair && pair[0] !== pair[1] && byId.has(pair[0]) && byId.has(pair[1])) {
      return [byId.get(pair[0])!, byId.get(pair[1])!]
    }
    return ready.length >= 2 ? [ready[0].data, ready[1].data] : null
  }, [pair, ready])

  const matrix = useMemo(
    () => (range && ready.length >= 2 ? correlationMatrix(ready.map((r) => r.data), range, frequency) : null),
    [ready, range, frequency],
  )
  const onSelectPair = useCallback((a: string, b: string) => setPair([a, b]), [])

  const rateOption = useMemo(() => {
    if (!range || rateRows.length === 0) return null
    const chartSeries: ChartSeries[] = rateRows.map(({ data, color }) => ({
      id: data.meta.id,
      name: data.meta.short,
      color,
      data: sliceRange(data.points, range).map(([t, v]) => [t, v, v]),
    }))
    return buildTimeSeriesOption({
      series: chartSeries,
      range,
      colors,
      endLabels: wide && chartSeries.length <= MAX_END_LABELS,
      formatY: (v) => `${v}%`,
      formatTooltipValue: (v) => formatUnitValue(v, 'percent'),
    })
  }, [rateRows, range, colors, wide])

  if (loadError) {
    return (
      <main className="app">
        <p className="error">Couldn't load data: {loadError}</p>
      </main>
    )
  }

  const legendRows = ready.length >= 2 ? ready : []
  const rangeText = range ? `${formatDate(range.from)} – ${formatDate(range.to)}` : ''

  return (
    <main className="app">
      <header className="app-header">
        <h1>Stocks-VS</h1>
        <p className="subtitle">
          Overlay the history of stocks, crypto, currencies, housing, bonds and commodities, and see how they move
          together.
        </p>
      </header>

      {!manifest ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <section className="controls" aria-label="Chart controls">
            <AssetPicker
              assets={manifest.assets}
              selection={selection}
              seriesColors={colors.series}
              max={SERIES_SLOTS}
              onToggle={onToggle}
            />
            <div className="controls-row">
              <RangeControl
                preset={preset}
                range={range}
                bounds={bounds}
                onPreset={onPreset}
                onCustom={onCustomRange}
              />
              <ModeControl mode={mode} logScale={logScale} onMode={setMode} onLogScale={setLogScale} />
              <FrequencyControl frequency={frequency} onFrequency={setFrequency} />
            </div>
          </section>

          {selection.length === 0 ? (
            <section className="card empty">Pick one or more assets above to start.</section>
          ) : (
            <div className={loading ? 'is-loading' : undefined} aria-busy={loading}>
              {legendRows.length > 0 && (
                <ul className="legend" aria-label="Legend">
                  {legendRows.map(({ data, color }) => (
                    <li key={data.meta.id}>
                      <span className="line-key" style={{ background: color }} aria-hidden="true" />
                      {data.meta.name}
                    </li>
                  ))}
                </ul>
              )}

              {priceOption && range && (
                <section className="card">
                  <div className="card-head">
                    <h2>{mode === 'rebased' ? 'Growth of 100' : 'Change since start'}</h2>
                    <p className="muted">
                      {rangeText}.{' '}
                      {mode === 'rebased'
                        ? 'Each line starts at 100 on its first date in the range.'
                        : 'Each line starts at 0% on its first date in the range.'}{' '}
                      {dragZoom && 'Drag across the chart to zoom in.'}
                    </p>
                  </div>
                  <EChart
                    option={priceOption}
                    height={wide ? 440 : 320}
                    ariaLabel={`Price chart, ${rangeText}. Values are listed in the summary table below.`}
                    onRangeSelect={dragZoom}
                  />
                </section>
              )}

              {rateOption && range && (
                <section className="card">
                  <div className="card-head">
                    <h2>Interest rates</h2>
                    <p className="muted">
                      Yields are percentages, not prices, so they get their own chart. When yields rise, bond prices
                      fall.
                    </p>
                  </div>
                  <EChart
                    option={rateOption}
                    height={wide ? 240 : 200}
                    ariaLabel={`Interest rate chart, ${rangeText}. Values are listed in the summary table below.`}
                    onRangeSelect={dragZoom}
                  />
                </section>
              )}

              {range && matrix && (
                <section className="card">
                  <div className="card-head">
                    <h2>Correlation of returns</h2>
                    <p className="muted">
                      {FREQUENCY_ADJECTIVE[frequency]} returns, {rangeText}. Pairs with monthly data (like home prices
                      or CPI) are compared monthly. Select a cell to see that pair in detail.
                    </p>
                  </div>
                  <CorrelationMatrix
                    rows={ready.map((r) => ({ series: r.data, color: r.color }))}
                    cells={matrix}
                    selected={activePair && [activePair[0].meta.id, activePair[1].meta.id]}
                    colors={colors}
                    onSelect={onSelectPair}
                  />
                </section>
              )}

              {range && activePair && (
                <PairDetail
                  a={activePair[0]}
                  b={activePair[1]}
                  options={ready.map((r) => ({ id: r.data.meta.id, name: r.data.meta.name }))}
                  range={range}
                  frequency={frequency}
                  colors={colors}
                  wide={wide}
                  onChange={onSelectPair}
                  onRangeSelect={dragZoom}
                />
              )}

              {range && ready.length > 0 && (
                <section className="card">
                  <div className="card-head">
                    <h2>Summary</h2>
                    <p className="muted">{rangeText}</p>
                  </div>
                  <SummaryTable rows={ready.map((r) => ({ series: r.data, color: r.color }))} range={range} />
                </section>
              )}

              {ready.length > 0 && (
                <section className="sources">
                  <h2>Data sources</h2>
                  <ul>
                    {ready.map(({ data: { meta } }) => (
                      <li key={meta.id}>
                        <a href={meta.sourceUrl} target="_blank" rel="noreferrer">
                          {meta.name}
                        </a>{' '}
                        <span className="muted">
                          · {meta.sourceLabel} ({meta.symbol}), {meta.frequency}, {meta.start.slice(0, 4)}–
                          {meta.end.slice(0, 4)}
                          {meta.notes ? `. ${meta.notes}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="muted">Data updated {formatDate(Date.parse(manifest.generated))}.</p>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </main>
  )
}

export default App
