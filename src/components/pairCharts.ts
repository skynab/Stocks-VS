import type { AssetKind } from '../data/types'
import { formatPeriod } from '../lib/dates'
import type { PairAnalysis } from '../lib/stats/analyze'
import { formatR, noiseBand, PERIOD_NOUN } from '../lib/stats/describe'
import type { ThemeColors } from '../lib/theme'
import type { ChartOption } from './EChart'

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

/** Returns are plotted in % for prices (log return × 100) and in points for rates. */
export function returnScale(kind: AssetKind): { factor: number; unit: string } {
  return kind === 'price' ? { factor: 100, unit: '%' } : { factor: 1, unit: ' pts' }
}

function fmtReturn(v: number, unit: string): string {
  const digits = unit === '%' ? 2 : 3
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}${unit}`
}

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  if (text != null) node.textContent = text
  return node
}

function baseTooltip(colors: ThemeColors) {
  return {
    confine: true,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    padding: [8, 10] as [number, number],
    textStyle: { color: colors.textPrimary, fontSize: 13 },
    extraCssText: 'box-shadow: 0 4px 16px rgba(0,0,0,0.12); border-radius: 8px;',
  }
}

function axisCommon(colors: ThemeColors) {
  return {
    axisLabel: { color: colors.textMuted, fontSize: 12 },
    axisTick: { show: false },
    axisLine: { lineStyle: { color: colors.axis } },
    splitLine: { lineStyle: { color: colors.grid } },
    nameTextStyle: { color: colors.textSecondary, fontSize: 12 },
  }
}

interface PairChartArgs {
  an: PairAnalysis
  aName: string
  bName: string
  aKind: AssetKind
  bKind: AssetKind
  colors: ThemeColors
  pointColor: string
}

/** Scatter of paired returns with the least-squares line. */
export function scatterOption({ an, aName, bName, aKind, bKind, colors, pointColor }: PairChartArgs): ChartOption {
  const sa = returnScale(aKind)
  const sb = returnScale(bKind)
  const { t, a, b } = an.returns
  const data = a.map((x, i) => [x * sa.factor, b[i] * sb.factor, t[i]])

  let line: number[][] = []
  if (an.regression) {
    const xs = data.map((d) => d[0])
    const lo = Math.min(...xs)
    const hi = Math.max(...xs)
    const y = (x: number) => sb.factor * (an.regression!.alpha + an.regression!.beta * (x / sa.factor))
    line = [
      [lo, y(lo)],
      [hi, y(hi)],
    ]
  }
  const per = PERIOD_NOUN[an.frequency][0]
  const many = data.length > 1500

  return {
    animation: false,
    textStyle: { fontFamily: FONT },
    grid: { left: 8, right: 16, top: 16, bottom: 8 },
    xAxis: {
      type: 'value',
      name: `${aName} (${sa.unit.trim()} per ${per})`,
      nameLocation: 'middle',
      nameGap: 28,
      scale: true,
      ...axisCommon(colors),
      axisLabel: { color: colors.textMuted, fontSize: 12, formatter: (v: number) => `${v}${sa.unit.trim() === '%' ? '%' : ''}` },
    },
    yAxis: {
      type: 'value',
      name: `${bName} (${sb.unit.trim()} per ${per})`,
      nameLocation: 'middle',
      nameGap: 44,
      scale: true,
      ...axisCommon(colors),
      axisLabel: { color: colors.textMuted, fontSize: 12, formatter: (v: number) => `${v}${sb.unit.trim() === '%' ? '%' : ''}` },
    },
    tooltip: {
      ...baseTooltip(colors),
      trigger: 'item',
      formatter: (p: unknown) => {
        const { seriesType, value } = p as { seriesType: string; value: number[] }
        const root = el('div', 'tt')
        if (seriesType !== 'scatter') {
          root.append(el('div', 'tt-date', 'Best-fit line'))
          return root
        }
        root.append(el('div', 'tt-date', formatPeriod(value[2], an.frequency)))
        for (const [name, v, unit] of [
          [aName, value[0], sa.unit],
          [bName, value[1], sb.unit],
        ] as [string, number, string][]) {
          const row = el('div', 'tt-row tt-row-plain')
          row.append(el('span', 'tt-value', fmtReturn(v, unit)), el('span', 'tt-name', name))
          root.append(row)
        }
        return root
      },
    },
    series: [
      {
        type: 'scatter',
        data,
        symbolSize: many ? 5 : 8,
        large: many,
        itemStyle: { color: pointColor, opacity: many ? 0.35 : 0.6, borderColor: colors.surface, borderWidth: many ? 0 : 1 },
        emphasis: { scale: 1.6, itemStyle: { opacity: 1 } },
      },
      {
        type: 'line',
        data: line,
        showSymbol: false,
        silent: true,
        lineStyle: { color: colors.textPrimary, width: 2 },
        z: 3,
      },
    ],
  }
}

/** Correlation at each lead/lag, with the ±1.96/√n band where a true zero correlation would land. */
export function lagOption({ an, aName, bName, colors, pointColor }: PairChartArgs): ChartOption {
  const [one, many] = PERIOD_NOUN[an.frequency]
  const band = noiseBand(an.n)
  const lagLabel = (lag: number) => (lag > 0 ? `+${lag}` : `${lag}`)
  const describe = (lag: number) => {
    if (lag === 0) return 'Same period'
    const k = Math.abs(lag)
    const leader = lag > 0 ? aName : bName
    return `${leader} leads by ${k} ${k === 1 ? one : many}`
  }

  return {
    animation: false,
    textStyle: { fontFamily: FONT },
    grid: { left: 8, right: 16, top: 16, bottom: 8 },
    xAxis: {
      type: 'category',
      data: an.lags.map((l) => lagLabel(l.lag)),
      name: `Lag (${many}). Positive: ${aName} moves first`,
      nameLocation: 'middle',
      nameGap: 28,
      ...axisCommon(colors),
      splitLine: { show: false },
      axisLabel: { color: colors.textMuted, fontSize: 12, interval: an.lags.length > 25 ? 4 : 1 },
    },
    yAxis: {
      type: 'value',
      ...axisCommon(colors),
      axisLine: { show: false },
      axisLabel: { color: colors.textMuted, fontSize: 12, formatter: (v: number) => formatR(v, 1) },
    },
    tooltip: {
      ...baseTooltip(colors),
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: colors.grid, opacity: 0.5 } },
      formatter: (p: unknown) => {
        const { dataIndex } = (p as { dataIndex: number }[])[0]
        const l = an.lags[dataIndex]
        const root = el('div', 'tt')
        root.append(el('div', 'tt-date', describe(l.lag)))
        const row = el('div', 'tt-row tt-row-plain')
        row.append(el('span', 'tt-value', `r = ${formatR(l.r)}`), el('span', 'tt-name', `n = ${l.n}`))
        root.append(row)
        if (Math.abs(l.r) <= noiseBand(l.n)) root.append(el('div', 'tt-extra', 'Within the noise band'))
        return root
      },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 18,
        data: an.lags.map((l) => ({
          value: l.r,
          itemStyle: {
            color: pointColor,
            opacity: Math.abs(l.r) <= noiseBand(l.n) ? 0.45 : 1,
            // Round only the end away from zero.
            borderRadius: l.r >= 0 ? [4, 4, 0, 0] : [0, 0, 4, 4],
          },
        })),
        markArea: {
          silent: true,
          itemStyle: { color: colors.grid, opacity: 0.6 },
          data: [[{ yAxis: -band }, { yAxis: band }]],
        },
      },
    ],
  }
}
