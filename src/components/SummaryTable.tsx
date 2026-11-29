import type { AssetSeries } from '../data/types'
import { formatDate } from '../lib/dates'
import { formatPercent, formatPoints, formatUnitValue } from '../lib/format'
import { type DateRange, sliceRange, summarize } from '../lib/transform'

interface Row {
  series: AssetSeries
  color: string
}

interface Props {
  rows: Row[]
  range: DateRange
}

/** Start/end values and headline changes for each selected asset over the selected range. */
export function SummaryTable({ rows, range }: Props) {
  return (
    <div className="table-wrap">
      <table className="summary">
        <caption className="visually-hidden">Summary of each selected asset over the selected date range</caption>
        <thead>
          <tr>
            <th scope="col">Asset</th>
            <th scope="col">First date</th>
            <th scope="col" className="num">Start</th>
            <th scope="col" className="num">End</th>
            <th scope="col" className="num">Change</th>
            <th scope="col" className="num" title="Compound annual growth rate">Per year</th>
            <th scope="col" className="num" title="Largest peak-to-trough decline">Max drawdown</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ series, color }) => {
            const { meta } = series
            const s = summarize(sliceRange(series.points, range), meta.kind)
            return (
              <tr key={meta.id}>
                <th scope="row">
                  <span className="line-key" style={{ background: color }} aria-hidden="true" />
                  {meta.name}
                </th>
                {s ? (
                  <>
                    <td>{formatDate(s.firstDate)}</td>
                    <td className="num">{formatUnitValue(s.firstValue, meta.unit)}</td>
                    <td className="num">{formatUnitValue(s.lastValue, meta.unit)}</td>
                    <td className="num">{meta.kind === 'rate' ? formatPoints(s.change) : formatPercent(s.change)}</td>
                    <td className="num">{s.annualized == null ? '—' : formatPercent(s.annualized)}</td>
                    <td className="num">{s.maxDrawdown == null ? '—' : formatPercent(s.maxDrawdown)}</td>
                  </>
                ) : (
                  <td colSpan={6} className="muted">
                    No data in this range
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
