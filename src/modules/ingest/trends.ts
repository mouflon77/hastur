import type { RawSignal } from '#/data/types'

const FALLBACK_TRENDS = [
  'humanoid robot',
  'AI gaming',
  'prediction market',
  'NFL',
  'F1',
  'meme coin',
  'viral meme',
]

/** Google Trends-style seed terms. No key required; falls back to curated list. */
export async function fetchTrendSeeds(): Promise<string[]> {
  try {
    const url =
      'https://trends.google.com/trends/api/dailytrends?hl=en-US&geo=US&ns=15'
    const res = await fetch(url, {
      headers: { 'User-Agent': 'hastur-pulse/0.1' },
      signal: AbortSignal.timeout(8000),
    })
    if (!res.ok) return FALLBACK_TRENDS
    const text = await res.text()
    const json = JSON.parse(text.replace(/^\)\]\}',?\n?/, ''))
    const days = json?.default?.trendingSearchesDays ?? []
    const titles: string[] = []
    for (const day of days) {
      for (const item of day.trendingSearches ?? []) {
        const t = item?.title?.query
        if (t) titles.push(String(t))
      }
    }
    return titles.length ? titles.slice(0, 12) : FALLBACK_TRENDS
  } catch {
    return FALLBACK_TRENDS
  }
}

export function extractEntities(text: string): string[] {
  const tickers = [...text.matchAll(/\$([A-Za-z]{2,10})/g)].map((m) =>
    m[1]!.toUpperCase(),
  )
  const tags = [...text.matchAll(/#([\w\u00c0-\u024f]{2,32})/g)].map(
    (m) => m[1]!,
  )
  // Proper-ish tokens only — NOT every word > 3 chars (that poisoned launch matching).
  const proper = [...text.matchAll(/\b([A-Z][a-z]{2,24})\b/g)].map((m) => m[1]!)
  const phrases = [
    ...text.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)+)\b/g),
  ].map((m) => m[1]!)
  return [...new Set([...tickers, ...tags, ...phrases, ...proper])].slice(0, 24)
}


export function ageLabel(iso: string): string {
  const mins = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 60000),
  )
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 48) return `${hrs}h ago`
  return `${Math.round(hrs / 24)}d ago`
}

/** Last sync first — first-seen alone made live rematches look “2d stale”. */
export function seenUpdatedLabel(createdAt: string, updatedAt: string): string {
  const first = ageLabel(createdAt)
  const updated = ageLabel(updatedAt)
  const updatedMs = new Date(updatedAt).getTime()
  const createdMs = new Date(createdAt).getTime()
  if (
    !Number.isFinite(updatedMs) ||
    !Number.isFinite(createdMs) ||
    Math.abs(updatedMs - createdMs) < 60_000
  ) {
    return updated
  }
  return `${updated} · first ${first}`
}

export type { RawSignal }
