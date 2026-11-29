import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'
import { AssetPicker } from './components/AssetPicker'
import { buildTimeSeriesOption, type ChartSeries } from './components/chartOptions'
import { CorrelationMatrix } from './components/CorrelationMatrix'
import { type DisplayMode, FrequencyControl, ModeControl, RangeControl } from './components/Controls'
import { EChart } from './components/EChart'
import { Guide } from './components/Guide'
import { PairDetail } from './components/PairDetail'
import { SummaryTable } from './components/SummaryTable'
import { ThemeToggle } from './components/ThemeToggle'
import { loadManifest, loadSeries } from './data/loader'
import type { AssetMeta, AssetSeries, Manifest } from './data/types'
import { formatDate, formatPeriod } from './lib/dates'
import { formatAxisValue, formatPercent, formatUnitValue, formatValue } from './lib/format'
import { initialSelection, type Selection, toggleSelection } from './lib/selection'
import { correlationMatrix } from './lib/stats/analyze'
import { FREQUENCY_ADJECTIVE } from './lib/stats/describe'
import type { Frequency } from './lib/stats/series'
import { SERIES_SLOTS, useThemeColors } from './lib/theme'
import {
  type DateRange,
  deflate,
  percentChange,
  presetRange,
  type RangePreset,
  rebase,
  sliceRange,
} from './lib/transform'
import { parseState, serializeState } from './lib/urlState'
import { useMediaQuery } from './lib/useMediaQuery'

/** Direct end-of-line labels only when they fit: few series and a wide enough chart. */
const MAX_END_LABELS = 4
const CPI_ID = 'cpi'

const initial = parseState(window.location.search)

/** US-dollar prices get deflated by US CPI; rates, CPI itself and non-USD amounts (EU earnings) don't. */
const isDeflatable = (m: AssetMeta) =>
  m.kind === 'price' && m.id !== CPI_ID && (!m.currency || m.currency === 'USD')

/** Tooltip "as of" label in the asset's own granularity: "Sep 2026" for monthly data, "2024" for yearly. */
const asOfFormatter = (m: AssetMeta) => (t: number) =>
  m.frequency === 'daily' || m.frequency === 'weekly' ? formatDate(t) : formatPeriod(t, m.frequency)

function App() {
  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [manifestError, setManifestError] = useState<string | null>(null)
  const [manifestAttempt, setManifestAttempt] = useState(0)
  const [selection, setSelection] = useState<Selection>(() => initialSelection(initial.assets.slice(0, SERIES_SLOTS)))
  const [series, setSeries] = useState<Record<string, AssetSeries>>({})
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [preset, setPreset] = useState<RangePreset | 'custom'>(initial.preset)
  const [customRange, setCustomRange] = useState<DateRange | null>(initial.custom)
  const [mode, setMode] = useState<DisplayMode>(initial.mode)
  const [logScale, setLogScale] = useState(initial.logScale)
  const [frequency, setFrequency] = useState<Frequency>(initial.frequency)
  const [pair, setPair] = useState<[string, string] | null>(initial.pair)
  const [real, setReal] = useState(initial.real)

  const colors = useThemeColors()
  const wide = useMediaQuery('(min-width: 760px)')
  // Drag-to-zoom would swallow touch scrolling, so it's only offered with a mouse or trackpad.
  const finePointer = useMediaQuery('(pointer: fine)')

  useEffect(() => {
    let cancelled = false
    loadManifest()
      .then((m) => {
        if (cancelled) return
        setManifest(m)
        // Drop asset ids from a shared link that this data set doesn't have.
        const known = new Set(m.assets.map((a) => a.id))
        setSelection((sel) => sel.filter((s) => known.has(s.id)))
      })
      .catch((e: Error) => !cancelled && setManifestError(e.message))
    return () => {
      cancelled = true
    }
  }, [manifestAttempt])

  const metaById = useMemo(() => new Map(manifest?.assets.map((a) => [a.id, a]) ?? []), [manifest])
  const cpiMeta = metaById.get(CPI_ID)
  const selectedMetas = useMemo(
    () => selection.map((s) => metaById.get(s.id)).filter((m): m is AssetMeta => !!m),
    [selection, metaById],
  )

  // Load every selected series (plus CPI when adjusting for inflation) that isn't in memory yet.
  const needed = useMemo(() => {
    const list = [...selectedMetas]
    if (real && cpiMeta && !list.includes(cpiMeta)) list.push(cpiMeta)
    return list
  }, [selectedMetas, real, cpiMeta])

  useEffect(() => {
    const missing = needed.filter((m) => !series[m.id] && !failed[m.id])
    if (missing.length === 0) return
    let cancelled = false
    Promise.allSettled(missing.map(loadSeries)).then((results) => {
      if (cancelled) return
      const loaded: Record<string, AssetSeries> = {}
      const errors: Record<string, string> = {}
      results.forEach((r, i) => {
        if (r.status === 'fulfilled') loaded[missing[i].id] = r.value
        else errors[missing[i].id] = String((r.reason as Error)?.message ?? r.reason)
      })
      if (Object.keys(loaded).length) setSeries((prev) => ({ ...prev, ...loaded }))
      if (Object.keys(errors).length) setFailed((prev) => ({ ...prev, ...errors }))
    })
    return () => {
      cancelled = true
    }
  }, [needed, series, failed])

  const cpi = series[CPI_ID]
  const realActive = real && !!cpi

  // Inflation-adjusted copies of the price series, when the toggle is on.
  const adjusted = useMemo(() => {
    if (!realActive) return series
    const out: Record<string, AssetSeries> = {}
    for (const [id, s] of Object.entries(series)) {
      out[id] = isDeflatable(s.meta) ? { meta: s.meta, points: deflate(s.points, cpi.points) } : s
    }
    return out
  }, [series, realActive, cpi])

  // Date bounds for presets. With inflation adjustment, prices can't start before CPI does.
  const rangeMetas = useMemo(
    () =>
      real && cpiMeta
        ? selectedMetas.map((m) => (isDeflatable(m) && m.start < cpiMeta.start ? { ...m, start: cpiMeta.start } : m))
        : selectedMetas,
    [selectedMetas, real, cpiMeta],
  )
  const range = useMemo(
    () => (preset === 'custom' ? customRange : presetRange(preset, rangeMetas)),
    [preset, customRange, rangeMetas],
  )
  const bounds = useMemo(() => presetRange('all', rangeMetas), [rangeMetas])
  const loadingMetas = needed.filter((m) => !series[m.id] && !failed[m.id])
  const loading = loadingMetas.length > 0
  const failedNames = Object.keys(failed).map((id) => metaById.get(id)?.name ?? id)

  // Keep the URL in sync so the current view can be bookmarked or shared.
  useEffect(() => {
    if (!manifest) return
    const q = serializeState({
      assets: selection.map((s) => s.id),
      preset,
      custom: customRange,
      mode,
      logScale,
      frequency,
      pair,
      real,
    })
    const url = `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(null, '', url)
    }
  }, [manifest, selection, preset, customRange, mode, logScale, frequency, pair, real])

  const onToggle = useCallback((id: string) => setSelection((s) => toggleSelection(s, id, SERIES_SLOTS)), [])
  const onPreset = useCallback((p: RangePreset) => setPreset(p), [])
  const onCustomRange = useCallback((r: DateRange) => {
    setCustomRange(r)
    setPreset('custom')
  }, [])
  const dragZoom = finePointer ? onCustomRange : undefined
  const onSelectPair = useCallback((a: string, b: string) => setPair([a, b]), [])

  // Series ready to draw, in selection order, each with its fixed color.
  const ready = useMemo(
    () =>
      selection
        .map((s) => ({ data: adjusted[s.id], color: colors.series[s.slot] }))
        .filter((r): r is { data: AssetSeries; color: string } => !!r.data),
    [selection, adjusted, colors],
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
        formatAsOf: asOfFormatter(data.meta),
      }
    })
    return buildTimeSeriesOption({
      series: chartSeries,
      range,
      colors,
      logScale: mode === 'rebased' && logScale,
      endLabels: wide && chartSeries.length <= MAX_END_LABELS,
      referenceY: mode === 'rebased' ? 100 : 0,
      formatY: mode === 'rebased' ? formatAxisValue : (v) => formatPercent(v, 0),
      formatTooltipValue: mode === 'rebased' ? formatValue : (v) => formatPercent(v),
    })
  }, [priceRows, range, mode, logScale, colors, wide])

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

  const legendRows = ready.length >= 2 ? ready : []
  const rangeText = range ? `${formatDate(range.from)} – ${formatDate(range.to)}` : ''
  const hasNonUsd = ready.some((r) => r.data.meta.currency && r.data.meta.currency !== 'USD')
  const realNote = realActive
    ? ` Prices are adjusted for inflation, in ${formatPeriod(cpi.points[cpi.points.length - 1][0], 'monthly')} dollars${
        hasNonUsd ? ' (euro-denominated series are not adjusted)' : ''
      }.`
    : ''

  return (
    <>
      <main className="app">
        <header className="app-header">
          <div>
            <h1>Stocks-VS</h1>
            <p className="subtitle">
              Overlay the history of stocks, crypto, currencies, housing, bonds and commodities, and see how they move
              together.
            </p>
          </div>
          <nav className="header-actions" aria-label="Page">
            <a href="#guide">How to read this</a>
            <ThemeToggle />
          </nav>
        </header>

        {manifestError ? (
          <section className="card notice notice-error" role="alert">
            <p>Couldn't load the list of assets: {manifestError}</p>
            <button type="button" className="button" onClick={() => {
                setManifestError(null)
                setManifestAttempt((n) => n + 1)
              }}>
              Try again
            </button>
          </section>
        ) : !manifest ? (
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
                <ModeControl
                  mode={mode}
                  logScale={logScale}
                  real={real}
                  onMode={setMode}
                  onLogScale={setLogScale}
                  onReal={setReal}
                />
                <FrequencyControl frequency={frequency} onFrequency={setFrequency} />
              </div>
            </section>

            {failedNames.length > 0 && (
              <section className="card notice notice-error" role="alert">
                <p>Couldn't load data for {failedNames.join(', ')}.</p>
                <button type="button" className="button" onClick={() => setFailed({})}>
                  Try again
                </button>
              </section>
            )}

            <p className="status muted" aria-live="polite">
              {loading ? `Loading ${loadingMetas.map((m) => m.short).join(', ')}…` : ''}
            </p>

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
                          : 'Each line starts at 0% on its first date in the range.'}
                        {realNote} {dragZoom && 'Drag across the chart to zoom in.'}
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
                      <h2>Rates</h2>
                      <p className="muted">
                        Interest and inflation rates are percentages, not prices, so they get their own chart instead of
                        a second axis. Their correlations use the change in the rate.
                      </p>
                    </div>
                    <EChart
                      option={rateOption}
                      height={wide ? 240 : 200}
                      ariaLabel={`Interest and inflation rate chart, ${rangeText}. Values are listed in the summary table below.`}
                      onRangeSelect={dragZoom}
                    />
                  </section>
                )}

                {range && matrix && (
                  <section className="card">
                    <div className="card-head">
                      <h2>Correlation of returns</h2>
                      {rateRows.length > 0 && <p className="muted small">For rates, the change in the rate.</p>}
                      <p className="muted">
                        {FREQUENCY_ADJECTIVE[frequency]} returns, {rangeText}. Pairs involving less frequent data (monthly
                        home prices, quarterly or yearly earnings) are compared at that frequency. Select a cell to see
                        that pair in detail.
                        {realActive && ' Prices are inflation-adjusted.'}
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
                      <p className="muted">
                        {rangeText}.{realNote}
                      </p>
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

            <Guide />
          </>
        )}
      </main>

      <footer className="site-footer">
        <p>
          For education and curiosity only. Not investment advice. Past relationships between assets don't predict
          future ones.
        </p>
        <p className="muted">Data: FRED (Federal Reserve Bank of St. Louis) and Yahoo Finance.</p>
      </footer>
    </>
  )
}

export default App
