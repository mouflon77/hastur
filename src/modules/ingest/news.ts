/**
 * News + sports RSS ingest.
 * Today: Google News (news) + ESPN (sports).
 * Later: extra aggregators / feeds can be appended to the lists below.
 */
import { extractEntities } from '#/modules/ingest/trends'
import type { RawSignal } from '#/data/types'

async function parseRss(url: string, source: 'news' | 'sports'): Promise<RawSignal[]> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'hastur-pulse/0.1' },
      signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) return []
    const xml = await res.text()
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].slice(0, 15)
    return items.map((m, i) => {
      const block = m[1]
      const title =
        block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/i)?.[1] ||
        block.match(/<title>(.*?)<\/title>/i)?.[1] ||
        'Untitled'
      const link =
        block.match(/<link>(.*?)<\/link>/i)?.[1] ||
        block.match(/<guid[^>]*>(.*?)<\/guid>/i)?.[1] ||
        null
      const pub =
        block.match(/<pubDate>(.*?)<\/pubDate>/i)?.[1] ||
        new Date().toISOString()
      const occurred = new Date(pub)
      return {
        source,
        source_id: link || `${source}-${i}-${title.slice(0, 24)}`,
        body: title.replace(/<[^>]+>/g, '').trim(),
        url: link,
        entities: extractEntities(title),
        engagement: Math.max(1, 20 - i),
        occurred_at: Number.isNaN(occurred.getTime())
          ? new Date().toISOString()
          : occurred.toISOString(),
      }
    })
  } catch {
    return []
  }
}

/** Google News RSS — extend this list when adding aggregators. */
const NEWS_FEEDS = [
  'https://news.google.com/rss/search?q=viral+OR+meme+OR+internet+culture&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en',
]

/** Sports RSS (separate source; shows under All, not the News tab). */
const SPORTS_FEEDS = [
  'https://www.espn.com/espn/rss/nfl/news',
  'https://www.espn.com/espn/rss/nba/news',
  'https://www.espn.com/espn/rss/soccer/news',
  'https://www.espn.com/espn/rss/rpm/news',
]

export async function fetchNewsSignals(): Promise<RawSignal[]> {
  const batches = await Promise.all(NEWS_FEEDS.map((u) => parseRss(u, 'news')))
  return batches.flat()
}

export async function fetchSportsSignals(): Promise<RawSignal[]> {
  const batches = await Promise.all(SPORTS_FEEDS.map((u) => parseRss(u, 'sports')))
  return batches.flat()
}
