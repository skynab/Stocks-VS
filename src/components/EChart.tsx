import {
  BarChart,
  type BarSeriesOption,
  LineChart,
  type LineSeriesOption,
  ScatterChart,
  type ScatterSeriesOption,
} from 'echarts/charts'
import {
  DataZoomComponent,
  GridComponent,
  type GridComponentOption,
  MarkAreaComponent,
  type MarkAreaComponentOption,
  MarkLineComponent,
  type MarkLineComponentOption,
  ToolboxComponent,
  type ToolboxComponentOption,
  TooltipComponent,
  type TooltipComponentOption,
} from 'echarts/components'
import * as echarts from 'echarts/core'
import { LabelLayout } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { useEffect, useRef } from 'react'
import type { DateRange } from '../lib/transform'

echarts.use([
  LineChart,
  ScatterChart,
  BarChart,
  MarkAreaComponent,
  GridComponent,
  TooltipComponent,
  ToolboxComponent,
  DataZoomComponent,
  MarkLineComponent,
  LabelLayout,
  CanvasRenderer,
])

export type ChartOption = echarts.ComposeOption<
  | LineSeriesOption
  | ScatterSeriesOption
  | BarSeriesOption
  | MarkAreaComponentOption
  | GridComponentOption
  | TooltipComponentOption
  | ToolboxComponentOption
  | MarkLineComponentOption
>

const DAY_MS = 86_400_000
const MIN_SELECTION_MS = 7 * DAY_MS

interface Props {
  option: ChartOption
  height: number
  ariaLabel: string
  /** Called when the user drags across the chart to select a date range. */
  onRangeSelect?: (range: DateRange) => void
}

interface DataZoomEvent {
  batch?: { startValue?: number; endValue?: number }[]
}

/** Thin React wrapper around an ECharts instance, with drag-to-select-a-date-range. */
export function EChart({ option, height, ariaLabel, onRangeSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)
  const onSelectRef = useRef(onRangeSelect)

  useEffect(() => {
    onSelectRef.current = onRangeSelect
  }, [onRangeSelect])

  useEffect(() => {
    const el = containerRef.current!
    const chart = echarts.init(el)
    chartRef.current = chart

    const ro = new ResizeObserver(() => chart.resize())
    ro.observe(el)

    chart.on('datazoom', (e) => {
      const sel = (e as DataZoomEvent).batch?.[0]
      if (sel?.startValue == null || sel.endValue == null) return
      const from = Math.floor(sel.startValue / DAY_MS) * DAY_MS
      const to = Math.floor(sel.endValue / DAY_MS) * DAY_MS
      if (to - from >= MIN_SELECTION_MS) onSelectRef.current?.({ from, to })
    })

    return () => {
      ro.disconnect()
      chart.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.setOption(option, { notMerge: true })
    // Keep drag-to-zoom armed so a plain drag selects a range (no toolbar click needed). Without a
    // handler it stays off, which also leaves touch scrolling alone.
    chart.dispatchAction({
      type: 'takeGlobalCursor',
      key: 'dataZoomSelect',
      dataZoomSelectActive: !!onSelectRef.current,
    })
  }, [option])

  return <div ref={containerRef} className="echart" style={{ height }} role="img" aria-label={ariaLabel} />
}
