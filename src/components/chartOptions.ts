import { formatDate } from '../lib/dates'
import type { ThemeColors } from '../lib/theme'
import type { DateRange } from '../lib/transform'
import type { ChartOption } from './EChart'

/** [time, plotted value, raw value] */
export type ChartPoint = [number, number, number]

export interface ChartSeries {
  id: string
  name: string
  color: string
  data: ChartPoint[]
  /** Formats the raw value for the tooltip, e.g. "$59,203". Omit to show only the plotted value. */
  formatRaw?: (v: number) => string
  /** Formats the date of a stale point in the tooltip's "as of" note (e.g. "2024" for yearly data). */
  formatAsOf?: (t: number) => string
}

interface BuildArgs {
  series: ChartSeries[]
  range: DateRange
  colors: ThemeColors
  formatY: (v: number) => string
  formatTooltipValue: (v: number) => string
  /** Draws a solid reference line at this y value (e.g. 100 for "growth of 100"). */
  referenceY?: number
  logScale?: boolean
  endLabels?: boolean
  /** Fixed y-axis bounds (e.g. -1..1 for correlations). */
  yMin?: number
  yMax?: number
}

const DAY_MS = 86_400_000
/** A point more than this far from the hovered date gets an "as of" note (monthly data etc.). */
const AS_OF_THRESHOLD_MS = 4 * DAY_MS

interface TooltipParam {
  axisValue: number
}

/** Last point at or before time t, or null if the series starts after t. */
function pointAtOrBefore(data: ChartPoint[], t: number): ChartPoint | null {
  let lo = 0
  let hi = data.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (data[mid][0] <= t) lo = mid + 1
    else hi = mid
  }
  return lo > 0 ? data[lo - 1] : null
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag)
  node.className = className
  if (text != null) node.textContent = text // textContent: names are data, never markup
  return node
}

function buildTooltip(params: TooltipParam[], args: BuildArgs): HTMLElement {
  const root = el('div', 'tt')
  if (params.length === 0) return root
  const axisTime = params[0].axisValue
  root.append(el('div', 'tt-date', formatDate(axisTime)))

  // ECharts only passes series with a point at exactly the hovered date, which drops weekday-only
  // series on weekends and monthly series most days. Look up every series' latest value instead.
  const rows = args.series
    .map((s) => ({ s, p: pointAtOrBefore(s.data, axisTime) }))
    .filter((r): r is { s: ChartSeries; p: ChartPoint } => r.p !== null)
    .sort((a, b) => b.p[1] - a.p[1])

  for (const { s, p } of rows) {
    const [t, plotted, raw] = p
    const row = el('div', 'tt-row')
    const key = el('span', 'tt-key')
    key.style.background = s.color
    row.append(key, el('span', 'tt-value', args.formatTooltipValue(plotted)), el('span', 'tt-name', s.name))

    const extra: string[] = []
    if (s.formatRaw) extra.push(s.formatRaw(raw))
    if (Math.abs(t - axisTime) > AS_OF_THRESHOLD_MS) extra.push(`as of ${(s.formatAsOf ?? formatDate)(t)}`)
    if (extra.length) row.append(el('span', 'tt-extra', extra.join(' · ')))
    root.append(row)
  }
  return root
}

export function buildTimeSeriesOption(args: BuildArgs): ChartOption {
  const { series, range, colors, logScale, endLabels, referenceY } = args
  const axisLabel = { color: colors.textMuted, fontSize: 12 }

  return {
    animation: false,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
    grid: { left: 8, right: endLabels ? 104 : 16, top: 12, bottom: 8 },
    // The toolbox must be "shown" for its drag-to-zoom handler to exist; zero-size empty icons
    // keep it invisible. EChart.tsx arms the handler so a plain drag selects a date range.
    toolbox: {
      show: true,
      itemSize: 0,
      showTitle: false,
      feature: { dataZoom: { yAxisIndex: 'none', icon: { zoom: 'path://', back: 'path://' } } },
    },
    xAxis: {
      type: 'time',
      min: range.from,
      max: range.to,
      axisLine: { lineStyle: { color: colors.axis } },
      axisTick: { show: false },
      axisLabel: { ...axisLabel, hideOverlap: true },
      splitLine: { show: false },
    },
    yAxis: {
      type: logScale ? 'log' : 'value',
      logBase: 10,
      scale: true,
      // A log axis otherwise snaps to powers of 10 (10…1,000), wasting most of the height on
      // short ranges. Fit it to the data with a little padding instead.
      ...(logScale
        ? {
            min: (e: { min: number }) => e.min / 1.08,
            max: (e: { max: number }) => e.max * 1.08,
          }
        : {}),
      ...(args.yMin != null ? { min: args.yMin } : {}),
      ...(args.yMax != null ? { max: args.yMax } : {}),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { ...axisLabel, formatter: (v: number) => args.formatY(v) },
      splitLine: { lineStyle: { color: colors.grid, width: 1 } },
      minorSplitLine: { show: !!logScale, lineStyle: { color: colors.grid, width: 1, opacity: 0.5 } },
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      axisPointer: { type: 'line', lineStyle: { color: colors.axis, width: 1 } },
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: colors.textPrimary, fontSize: 13 },
      extraCssText: 'box-shadow: 0 4px 16px rgba(0,0,0,0.12); border-radius: 8px;',
      formatter: (p: unknown) => buildTooltip((Array.isArray(p) ? p : [p]) as TooltipParam[], args),
    },
    series: series.map((s, i) => ({
      id: s.id,
      name: s.name,
      type: 'line',
      data: s.data,
      encode: { x: 0, y: 1 },
      showSymbol: false,
      symbolSize: 8,
      sampling: 'lttb',
      lineStyle: { width: 2, color: s.color },
      itemStyle: { color: s.color, borderColor: colors.surface, borderWidth: 2 },
      emphasis: { disabled: true },
      endLabel: endLabels
        ? { show: true, formatter: '{a}', color: colors.textSecondary, fontSize: 12, distance: 8 }
        : undefined,
      labelLayout: endLabels ? { moveOverlap: 'shiftY' } : undefined,
      markLine:
        i === 0 && referenceY != null
          ? {
              silent: true,
              symbol: 'none',
              label: { show: false },
              lineStyle: { color: colors.axis, width: 1, type: 'solid' },
              data: [{ yAxis: referenceY }],
            }
          : undefined,
    })),
  }
}
