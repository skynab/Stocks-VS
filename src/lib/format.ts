const num = (digits: number) =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })

const fmt0 = num(0)
const fmt1 = num(1)
const fmt2 = num(2)

const small4 = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })

/** Index-style number with precision that adapts to magnitude: 12,345 / 243.5 / 1.08 / 0.1878 */
export function formatValue(v: number): string {
  const a = Math.abs(v)
  if (a >= 10_000) return fmt0.format(v)
  if (a >= 100) return fmt1.format(v)
  if (a >= 1 || a === 0) return fmt2.format(v)
  return small4.format(v) // 0.1878, not 0.19
}

const axisBig = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const axisSmall = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/** Axis tick: no trailing zeros. 100,000 / 250 / 1.5 */
export function formatAxisValue(v: number): string {
  return Math.abs(v) >= 10 ? axisBig.format(v) : axisSmall.format(v)
}

/** +12.3% / -4.0% */
export function formatPercent(v: number, digits = 1): string {
  const s = num(digits).format(v)
  return `${v > 0 ? '+' : ''}${s}%`
}

/** Change in percentage points: +0.25 pts */
export function formatPoints(v: number): string {
  return `${v > 0 ? '+' : ''}${fmt2.format(v)} pts`
}

const fxSmall = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4, minimumSignificantDigits: 4 })

/** Raw asset value with its unit. */
export function formatUnitValue(v: number, unit: string): string {
  switch (unit) {
    case 'usd':
      return `$${formatValue(v)}`
    case 'eur':
      return `€${formatValue(v)}`
    case 'percent':
      return `${fmt2.format(v)}%`
    case 'usd_fx':
      // US dollars per unit of a currency: $1.0981 per euro, $0.006299 per yen.
      return Math.abs(v) >= 0.1 ? `$${num(4).format(v)}` : `$${fxSmall.format(v)}`
    default:
      return formatValue(v)
  }
}
