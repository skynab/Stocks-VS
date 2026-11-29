import { parseDate } from '../lib/dates'
import type { AssetMeta, AssetSeries, Manifest, Point } from './types'

const DATA_URL = `${import.meta.env.BASE_URL}data/`

let manifestPromise: Promise<Manifest> | null = null
const seriesCache = new Map<string, Promise<AssetSeries>>()

async function getJson<T>(url: string): Promise<T> {
  const resp = await fetch(url)
  if (!resp.ok) throw new Error(`Failed to load ${url}: ${resp.status} ${resp.statusText}`)
  return (await resp.json()) as T
}

export function loadManifest(): Promise<Manifest> {
  manifestPromise ??= getJson<Manifest>(`${DATA_URL}manifest.json`).catch((err) => {
    manifestPromise = null // allow a retry
    throw err
  })
  return manifestPromise
}

interface AssetFile {
  series: [string, number][]
}

/** Load one asset's full history. Results are cached for the lifetime of the page. */
export function loadSeries(meta: AssetMeta): Promise<AssetSeries> {
  let p = seriesCache.get(meta.id)
  if (!p) {
    p = getJson<AssetFile>(`${DATA_URL}${meta.file}`).then((file) => ({
      meta,
      points: file.series.map(([d, v]): Point => [parseDate(d), v]),
    }))
    p.catch(() => seriesCache.delete(meta.id))
    seriesCache.set(meta.id, p)
  }
  return p
}
