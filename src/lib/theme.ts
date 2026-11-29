import { useEffect, useState } from 'react'

export const SERIES_SLOTS = 8

export interface ThemeColors {
  surface: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  grid: string
  axis: string
  border: string
  /** series[0] is slot 1 */
  series: string[]
  diverging: { neg: string; mid: string; pos: string }
}

function readColors(): ThemeColors {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string) => css.getPropertyValue(name).trim()
  return {
    surface: v('--surface'),
    textPrimary: v('--text-primary'),
    textSecondary: v('--text-secondary'),
    textMuted: v('--text-muted'),
    grid: v('--grid'),
    axis: v('--axis'),
    border: v('--border'),
    series: Array.from({ length: SERIES_SLOTS }, (_, i) => v(`--series-${i + 1}`)),
    diverging: { neg: v('--div-neg'), mid: v('--div-mid'), pos: v('--div-pos') },
  }
}

/**
 * Chart libraries draw on a canvas and can't use CSS variables, so read the resolved token values
 * and re-read them when the light/dark theme changes (OS setting or a data-theme attribute).
 */
export function useThemeColors(): ThemeColors {
  const [colors, setColors] = useState(readColors)
  useEffect(() => {
    const update = () => setColors(readColors())
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', update)
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => {
      mq.removeEventListener('change', update)
      observer.disconnect()
    }
  }, [])
  return colors
}
