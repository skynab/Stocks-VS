import type { AssetMeta } from '../data/types'
import type { Selection } from '../lib/selection'

interface Props {
  assets: AssetMeta[]
  selection: Selection
  seriesColors: string[]
  max: number
  onToggle: (id: string) => void
}

/** Assets grouped by category as toggle chips; a selected chip shows its series color. */
export function AssetPicker({ assets, selection, seriesColors, max, onToggle }: Props) {
  const categories = [...new Set(assets.map((a) => a.category))]
  const full = selection.length >= max

  return (
    <fieldset className="picker">
      <legend className="control-label">
        Assets <span className="muted">({selection.length} of {max} max)</span>
      </legend>
      <div className="picker-groups">
        {categories.map((cat) => (
          <div key={cat} className="picker-group">
            <span className="picker-category">{cat}</span>
            <div className="chips">
              {assets
                .filter((a) => a.category === cat)
                .map((a) => {
                  const sel = selection.find((s) => s.id === a.id)
                  const disabled = !sel && full
                  return (
                    <label
                      key={a.id}
                      className={`chip${sel ? ' chip-on' : ''}${disabled ? ' chip-disabled' : ''}`}
                      title={disabled ? `Up to ${max} assets at once` : `${a.name}: data from ${a.start.slice(0, 4)}`}
                    >
                      <input
                        type="checkbox"
                        className="visually-hidden"
                        checked={!!sel}
                        disabled={disabled}
                        onChange={() => onToggle(a.id)}
                      />
                      <span
                        className="chip-key"
                        style={sel ? { background: seriesColors[sel.slot] } : undefined}
                        aria-hidden="true"
                      />
                      {a.name}
                    </label>
                  )
                })}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  )
}
