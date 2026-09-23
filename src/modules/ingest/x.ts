import { extractEntities, fetchTrendSeeds } from '#/modules/ingest/trends'
import type { RawSignal } from '#/data/types'

export async function fetchXSignals(): Promise<RawSignal[]> {
  const token = process.env.X_BEARER_TOKEN
  if (!token) return []

  try {
    const seeds = (await fetchTrendSeeds()).slice(0, 4)
    const query = seeds.map((s) => `"${s}"`).join(' OR ') + ' -is:retweet lang:en'
    const url = new URL('https://api.twitter.com/2/tweets/search/recent')
    url.searchParams.set('query', query)
    url.searchParams.set('max_results', '20')
    url.searchParams.set('tweet.fields', 'created_at,public_metrics,entities')

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) return []
    const json = (await res.json()) as {
      data?: Array<{
        id: string
        text: string
        created_at?: string
        public_metrics?: { like_count?: number; retweet_count?: number }
      }>
    }

    return (json.data ?? []).map((t) => {
      const engagement =
        (t.public_metrics?.like_count ?? 0) +
        (t.public_metrics?.retweet_count ?? 0) * 2
      return {
        source: 'x' as const,
        source_id: t.id,
        body: t.text,
        url: `https://x.com/i/web/status/${t.id}`,
        entities: extractEntities(t.text),
        engagement,
        occurred_at: t.created_at ?? new Date().toISOString(),
      }
    })
  } catch {
    return []
  }
}
