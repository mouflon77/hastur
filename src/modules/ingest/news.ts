/**
 * News + sports RSS ingest.
 * Today: Google News (+ Worker-safe fallbacks) + ESPN (sports).
 * Later: extra aggregators / feeds can be appended to the lists below.
 */
import { extractEntities } from '#/modules/ingest/trends'
import type { RawSignal } from '#/data/types'

const BROWSER_UA =
  'Mozilla/5.0 (compatible; HasturBot/1.0; +https://hastur.mouflonover.workers.dev)'

async function parseRss(
  url: string,
  source: 'news' | 'sports',
): Promise<{ signals: RawSignal[]; error?: string }> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) {
      return {
        signals: [],
        error: `RSS ${res.status} ${url.slice(0, 60)}`,
      }
    }
    const xml = await res.text()
    // Google sometimes returns a consent / empty HTML shell to datacenter IPs.
    if (!/<item[\s>]/i.test(xml) && !/<entry[\s>]/i.test(xml)) {
      return {
        signals: [],
        error: `RSS empty/blocked ${url.slice(0, 60)}`,
      }
    }
    const items = [
      ...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi),
      ...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi),
    ].slice(0, 15)
    const signals = items.map((m, i) => {
      const block = m[1]!
      const title =
        block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/i)?.[1] ||
        block.match(/<title[^>]*>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/i)?.[1] ||
        'Untitled'
      const link =
        block.match(/<link>(.*?)<\/link>/i)?.[1] ||
        block.match(/<link[^>]+href="([^"]+)"/i)?.[1] ||
        block.match(/<guid[^>]*>(.*?)<\/guid>/i)?.[1] ||
        null
      const pub =
        block.match(/<pubDate>(.*?)<\/pubDate>/i)?.[1] ||
        block.match(/<published>(.*?)<\/published>/i)?.[1] ||
        block.match(/<updated>(.*?)<\/updated>/i)?.[1] ||
        new Date().toISOString()
      const occurred = new Date(pub)
      const cleanTitle = title.replace(/<[^>]+>/g, '').trim()
      return {
        source,
        source_id: link || `${source}-${i}-${cleanTitle.slice(0, 24)}`,
        body: cleanTitle,
        url: link,
        entities: extractEntities(cleanTitle),
        engagement: Math.max(1, 20 - i),
        occurred_at: Number.isNaN(occurred.getTime())
          ? new Date().toISOString()
          : occurred.toISOString(),
      }
    })
    return { signals }
  } catch (e) {
    return {
      signals: [],
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

/** Reddit JSON — usually reachable from Cloudflare Workers when Google RSS is not. */
async function fetchRedditNews(): Promise<RawSignal[]> {
  try {
    const res = await fetch(
      'https://www.reddit.com/r/internetculture+memes+viral+technology/hot.json?limit=25',
      {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      },
    )
    if (!res.ok) return []
    const json = (await res.json()) as {
      data?: {
        children?: Array<{
          data?: {
            id?: string
            title?: string
            url?: string
            permalink?: string
            score?: number
            created_utc?: number
            subreddit?: string
          }
        }>
      }
    }
    const out: RawSignal[] = []
    for (const child of json.data?.children ?? []) {
      const d = child.data
      if (!d?.id || !d.title) continue
      const body = d.subreddit ? `${d.title} — r/${d.subreddit}` : d.title
      out.push({
        source: 'news',
        source_id: `reddit-${d.id}`,
        body,
        url: d.url?.startsWith('http')
          ? d.url
          : `https://www.reddit.com${d.permalink ?? ''}`,
        entities: extractEntities(d.title),
        engagement: Math.max(1, Math.min(99, Math.round((d.score ?? 0) / 50))),
        occurred_at: d.created_utc
          ? new Date(d.created_utc * 1000).toISOString()
          : new Date().toISOString(),
      })
    }
    return out
  } catch {
    return []
  }
}

/** Hacker News top — Worker-friendly JSON. */
async function fetchHnNews(): Promise<RawSignal[]> {
  try {
    const idsRes = await fetch(
      'https://hacker-news.firebaseio.com/v0/topstories.json',
      { signal: AbortSignal.timeout(8000) },
    )
    if (!idsRes.ok) return []
    const ids = ((await idsRes.json()) as number[]).slice(0, 12)
    const stories = await Promise.all(
      ids.map(async (id) => {
        const r = await fetch(
          `https://hacker-news.firebaseio.com/v0/item/${id}.json`,
          { signal: AbortSignal.timeout(8000) },
        )
        if (!r.ok) return null
        return (await r.json()) as {
          id?: number
          title?: string
          url?: string
          score?: number
          time?: number
        }
      }),
    )
    const out: RawSignal[] = []
    for (const s of stories) {
      if (!s?.id || !s.title) continue
      out.push({
        source: 'news',
        source_id: `hn-${s.id}`,
        body: s.title,
        url: s.url ?? `https://news.ycombinator.com/item?id=${s.id}`,
        entities: extractEntities(s.title),
        engagement: Math.max(1, Math.min(99, Math.round((s.score ?? 0) / 20))),
        occurred_at: s.time
          ? new Date(s.time * 1000).toISOString()
          : new Date().toISOString(),
      })
    }
    return out
  } catch {
    return []
  }
}

/** Google News RSS — extend this list when adding aggregators. */
const NEWS_FEEDS = [
  'https://news.google.com/rss/search?q=viral+OR+meme+OR+internet+culture&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en',
  'https://feeds.bbci.co.uk/news/technology/rss.xml',
  'https://www.reddit.com/r/internetculture/.rss',
]

/** Sports RSS (separate source; shows under All, not the News tab). */
const SPORTS_FEEDS = [
  'https://www.espn.com/espn/rss/nfl/news',
  'https://www.espn.com/espn/rss/nba/news',
  'https://www.espn.com/espn/rss/soccer/news',
  'https://www.espn.com/espn/rss/rpm/news',
]

export type NewsBatch = {
  signals: RawSignal[]
  error?: string
}

export async function fetchNewsSignals(): Promise<RawSignal[]> {
  const batch = await fetchNewsBatch()
  return batch.signals
}

export async function fetchNewsBatch(): Promise<NewsBatch> {
  // Prefer Worker-reachable JSON sources first — Google RSS often returns empty
  // shells from Cloudflare IPs and burns the request budget.
  const [reddit, hn] = await Promise.all([fetchRedditNews(), fetchHnNews()])
  const errors: string[] = []
  const rssBatches = await Promise.all(
    NEWS_FEEDS.map(async (u) => {
      const r = await parseRss(u, 'news')
      if (r.error) errors.push(r.error)
      return r.signals
    }),
  )

  const byId = new Map<string, RawSignal>()
  for (const s of [...reddit, ...hn, ...rssBatches.flat()]) {
    if (!byId.has(s.source_id)) byId.set(s.source_id, s)
  }
  const out = [...byId.values()].slice(0, 60)

  return {
    signals: out,
    error: out.length
      ? undefined
      : errors[0] ?? 'All news feeds returned 0 items (Worker may be blocked)',
  }
}

export async function fetchSportsSignals(): Promise<RawSignal[]> {
  const batches = await Promise.all(
    SPORTS_FEEDS.map(async (u) => (await parseRss(u, 'sports')).signals),
  )
  return batches.flat()
}
