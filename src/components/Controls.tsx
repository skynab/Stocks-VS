import { FREQUENCIES, type Frequency } from '../lib/stats/series'
import { parseDate, toIsoDate } from '../lib/dates'
import { type DateRange, RANGE_PRESETS, type RangePreset } from '../lib/transform'

export type DisplayMode = 'rebased' | 'percent'

interface RangeProps {
  preset: RangePreset | 'custom'
  range: DateRange | null
  bounds: DateRange | null
  onPreset: (p: RangePreset) => void
  onCustom: (r: DateRange) => void
}

export function RangeControl({ preset, range, bounds, onPreset, onCustom }: RangeProps) {
  const setFrom = (iso: string) => {
    if (!iso || !range) return
    const from = parseDate(iso)
    if (from < range.to) onCustom({ from, to: range.to })
  }
  const setTo = (iso: string) => {
    if (!iso || !range) return
    const to = parseDate(iso)
    if (to > range.from) onCustom({ from: range.from, to })
  }
  const min = bounds ? toIsoDate(bounds.from) : undefined
  const max = bounds ? toIsoDate(bounds.to) : undefined

  return (
    <div className="control">
      <span className="control-label" id="range-label">
        Date range
      </span>
      <div className="control-row">
        <div className="segmented" role="group" aria-labelledby="range-label">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={p.title}
              aria-pressed={preset === p.id}
              onClick={() => onPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="date-inputs">
          <label>
            <span className="visually-hidden">From</span>
            <input
              type="date"
              value={range ? toIsoDate(range.from) : ''}
              min={min}
              max={max}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <span className="muted" aria-hidden="true">
            –
          </span>
          <label>
            <span className="visually-hidden">To</span>
            <input
              type="date"
              value={range ? toIsoDate(range.to) : ''}
              min={min}
              max={max}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
      </div>
    </div>
  )
}

interface FrequencyProps {
  frequency: Frequency
  onFrequency: (f: Frequency) => void
}

export function FrequencyControl({ frequency, onFrequency }: FrequencyProps) {
  return (
    <div className="control">
      <span className="control-label" id="freq-label" title="How often returns are measured for correlations">
        Compare returns
      </span>
      <div className="segmented" role="group" aria-labelledby="freq-label">
        {FREQUENCIES.map((f) => (
          <button key={f.id} type="button" aria-pressed={frequency === f.id} onClick={() => onFrequency(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
    </div>
  )
}

interface ModeProps {
  mode: DisplayMode
  logScale: boolean
  real: boolean
  onMode: (m: DisplayMode) => void
  onLogScale: (v: boolean) => void
  onReal: (v: boolean) => void
}

export function ModeControl({ mode, logScale, real, onMode, onLogScale, onReal }: ModeProps) {
  return (
    <div className="control">
      <span className="control-label" id="mode-label">
        Show prices as
      </span>
      <div className="control-row">
        <div className="segmented" role="group" aria-labelledby="mode-label">
          <button type="button" aria-pressed={mode === 'rebased'} onClick={() => onMode('rebased')}>
            Growth of 100
          </button>
          <button type="button" aria-pressed={mode === 'percent'} onClick={() => onMode('percent')}>
            % change
          </button>
        </div>
        <label className="checkbox" title={mode === 'percent' ? 'Log scale needs "Growth of 100"' : undefined}>
          <input
            type="checkbox"
            checked={logScale && mode === 'rebased'}
            disabled={mode !== 'rebased'}
            onChange={(e) => onLogScale(e.target.checked)}
          />
          Log scale
        </label>
        <label className="checkbox" title="Divide prices by the Consumer Price Index">
          <input type="checkbox" checked={real} onChange={(e) => onReal(e.target.checked)} />
          Adjust for inflation
        </label>
      </div>
    </div>
  )
}
