/**
 * The page's settings, encoded in the URL query so any view can be bookmarked or shared.
 * Only values that differ from the defaults are written, to keep links short.
 *
 *   ?a=sp500,gold&range=10Y&mode=pct&log=0&freq=daily&pair=sp500,gold&real=1
 *   ?range=2008-01-01_2012-12-31
 */
import type { DisplayMode } from '../components/Controls'
import { parseDate, toIsoDate } from './dates'
import { type Frequency, FREQUENCIES } from './stats/series'
import { type DateRange, RANGE_PRESETS, type RangePreset } from './transform'

export interface ViewState {
  assets: string[]
  preset: RangePreset | 'custom'
  /** Only used when preset is 'custom'. */
  custom: DateRange | null
  mode: DisplayMode
  logScale: boolean
  frequency: Frequency
  pair: [string, string] | null
  real: boolean
}

export const DEFAULT_STATE: ViewState = {
  assets: ['sp500', 'bitcoin', 'housing', 'gold'],
  preset: 'overlap',
  custom: null,
  mode: 'rebased',
  logScale: true,
  frequency: 'monthly',
  pair: null,
  real: false,
}

const ID_RE = /^[a-z0-9_]{1,40}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function parseIds(value: string | null): string[] | null {
  if (value == null) return null
  const ids = value.split(',').filter((s) => ID_RE.test(s))
  return [...new Set(ids)]
}

export function parseState(search: string): ViewState {
  const q = new URLSearchParams(search)
  const s: ViewState = { ...DEFAULT_STATE }

  const assets = parseIds(q.get('a'))
  if (assets) s.assets = assets

  const range = q.get('range')
  if (range) {
    if (RANGE_PRESETS.some((p) => p.id === range)) {
      s.preset = range as RangePreset
    } else {
      const [from, to] = range.split('_')
      if (DATE_RE.test(from ?? '') && DATE_RE.test(to ?? '')) {
        const r = { from: parseDate(from), to: parseDate(to) }
        if (Number.isFinite(r.from) && Number.isFinite(r.to) && r.from < r.to) {
          s.preset = 'custom'
          s.custom = r
        }
      }
    }
  }

  if (q.get('mode') === 'pct') s.mode = 'percent'
  if (q.get('log') === '0') s.logScale = false
  const freq = q.get('freq')
  if (FREQUENCIES.some((f) => f.id === freq)) s.frequency = freq as Frequency
  const pair = parseIds(q.get('pair'))
  if (pair && pair.length === 2) s.pair = [pair[0], pair[1]]
  if (q.get('real') === '1') s.real = true
  return s
}

export function serializeState(s: ViewState): string {
  const q = new URLSearchParams()
  if (s.assets.join(',') !== DEFAULT_STATE.assets.join(',')) q.set('a', s.assets.join(','))
  if (s.preset === 'custom' && s.custom) q.set('range', `${toIsoDate(s.custom.from)}_${toIsoDate(s.custom.to)}`)
  else if (s.preset !== DEFAULT_STATE.preset && s.preset !== 'custom') q.set('range', s.preset)
  if (s.mode === 'percent') q.set('mode', 'pct')
  if (!s.logScale) q.set('log', '0')
  if (s.frequency !== DEFAULT_STATE.frequency) q.set('freq', s.frequency)
  if (s.pair) q.set('pair', s.pair.join(','))
  if (s.real) q.set('real', '1')
  // URLSearchParams encodes commas; they're safe in a query and keep links readable.
  return q.toString().replace(/%2C/g, ',')
}
