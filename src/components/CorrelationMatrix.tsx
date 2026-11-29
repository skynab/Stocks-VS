import type { AssetSeries } from '../data/types'
import { bestTextColor, divergingColor } from '../lib/color'
import type { MatrixCell } from '../lib/stats/analyze'
import { describeStrength } from '../lib/stats/correlation'
import { formatR } from '../lib/stats/describe'
import type { ThemeColors } from '../lib/theme'

interface Props {
  rows: { series: AssetSeries; color: string }[]
  cells: (MatrixCell | null)[][]
  selected: [string, string] | null
  colors: ThemeColors
  onSelect: (a: string, b: string) => void
}

/** Heatmap of pairwise return correlations. Each off-diagonal cell is a button opening that pair. */
export function CorrelationMatrix({ rows, cells, selected, colors, onSelect }: Props) {
  const isSelected = (a: string, b: string) =>
    !!selected && ((selected[0] === a && selected[1] === b) || (selected[0] === b && selected[1] === a))
  const textChoices = [colors.textPrimary, '#ffffff', '#0b0b0b']

  return (
    <div>
      <div className="matrix-wrap">
        <table className="matrix">
          <caption className="visually-hidden">
            Correlation of returns for each pair of selected assets. Select a cell for details.
          </caption>
          <thead>
            <tr>
              <td />
              {rows.map(({ series }) => (
                <th key={series.meta.id} scope="col">
                  {series.meta.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ series: rowSeries, color }, i) => (
              <tr key={rowSeries.meta.id}>
                <th scope="row">
                  <span className="line-key" style={{ background: color }} aria-hidden="true" />
                  {rowSeries.meta.short}
                </th>
                {rows.map(({ series: colSeries }, j) => {
                  if (i === j) {
                    return (
                      <td key={colSeries.meta.id} className="matrix-diag" aria-label="Same asset">
                        1
                      </td>
                    )
                  }
                  const cell = cells[i][j]
                  const a = rowSeries.meta
                  const b = colSeries.meta
                  if (!cell) {
                    return (
                      <td key={b.id} className="matrix-empty" title={`${a.short} vs ${b.short}: not enough overlapping data`}>
                        —
                      </td>
                    )
                  }
                  const bg = divergingColor(cell.r, colors.diverging)
                  const label = `${a.short} vs ${b.short}: r = ${formatR(cell.r)}, ${describeStrength(cell.r)} ${
                    cell.r >= 0 ? 'positive' : 'negative'
                  }, ${cell.frequency} returns, n = ${cell.n}`
                  return (
                    <td key={b.id} className="matrix-cell">
                      <button
                        type="button"
                        className={isSelected(a.id, b.id) ? 'is-selected' : undefined}
                        style={{ background: bg, color: bestTextColor(bg, textChoices) }}
                        title={label}
                        aria-label={label}
                        aria-pressed={isSelected(a.id, b.id)}
                        onClick={() => onSelect(a.id, b.id)}
                      >
                        {formatR(cell.r)}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DivergingLegend colors={colors} />
    </div>
  )
}

function DivergingLegend({ colors }: { colors: ThemeColors }) {
  const stops = [-1, -0.5, 0, 0.5, 1].map((v, i) => `${divergingColor(v, colors.diverging)} ${i * 25}%`)
  return (
    <div className="div-legend" aria-hidden="true">
      <div className="div-legend-bar" style={{ background: `linear-gradient(to right, ${stops.join(', ')})` }} />
      <div className="div-legend-labels">
        <span>−1 move opposite</span>
        <span>0 unrelated</span>
        <span>+1 move together</span>
      </div>
    </div>
  )
}
