/** All dates are handled as UTC midnight timestamps so there are no time-zone shifts. */

const DAY_MS = 86_400_000
export const YEAR_MS = 365.25 * DAY_MS

/** "2024-03-15" -> UTC ms */
export function parseDate(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

/** UTC ms -> "2024-03-15" */
export function toIsoDate(t: number): string {
  return new Date(t).toISOString().slice(0, 10)
}

/** Move a UTC date back by whole years, clamping Feb 29 to Feb 28. */
export function subtractYears(t: number, years: number): number {
  const d = new Date(t)
  const y = d.getUTCFullYear() - years
  const m = d.getUTCMonth()
  const day = Math.min(d.getUTCDate(), daysInMonth(y, m))
  return Date.UTC(y, m, day)
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
}

const longFmt = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})

/** UTC ms -> "Mar 15, 2024" */
export function formatDate(t: number): string {
  return longFmt.format(t)
}

const monthFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * Label for a resampled period key (see periodKey in stats/series.ts): daily "Mar 15, 2024",
 * weekly "Week of Mar 11, 2024", monthly "Mar 2024", quarterly "Q1 2024", annual "2024".
 */
export function formatPeriod(t: number, freq: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual'): string {
  const d = new Date(t)
  if (freq === 'annual') return String(d.getUTCFullYear())
  if (freq === 'quarterly') return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`
  if (freq === 'monthly') return monthFmt.format(t)
  if (freq === 'weekly') return `Week of ${longFmt.format(t)}`
  return longFmt.format(t)
}
