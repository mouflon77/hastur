/**
 * News + sports RSS ingest.
 * Today: Google News (+ Worker-safe fallbacks) + ESPN (sports).
 * Later: extra aggregators / feeds can be appended to the lists below.
 */
import { extractEntities } from '#/modules/ingest/trends'
import { sameNarrative } from '#/lib/storyLinks'
import { listEnabledRssUrls, recordRssProbe } from '#/data/queries/rssFeeds'
import type { RawSignal } from '#/data/types'

/** Google's edge 503s a UA that says "bot". A normal reader is what their RSS expects. */
const READER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** Reddit asks for an identifiable client and blocks a generic browser string. */
const REDDIT_UA = 'hastur-pulse/1.0 (+https://hastur.mouflonover.workers.dev)'

function decodeXml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .trim()
}

async function parseRss(
  url: string,
  source: 'news' | 'sports',
  maxChars = 80_000,
): Promise<{ signals: RawSignal[]; error?: string }> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': READER_UA,
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) {
      return {
        signals: [],
        error: `RSS ${res.status} ${url.slice(0, 60)}`,
      }
    }
    const xml = (await res.text()).slice(0, maxChars)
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
      const cleanTitle = decodeXml(title)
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

/**
 * One Google News search for this subject. Used when the library has the
 * headline but not the rest of the coverage that decides whether it spreads.
 */
export async function searchNewsForSubject(phrase: string): Promise<RawSignal[]> {
  const q = encodeURIComponent(phrase)
  const google = `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`
  let { signals } = await parseRss(google, 'news')
  // Cloudflare's address is a datacenter IP. Google often 503s it even with a
  // browser UA. Bing's public news RSS is the same search, and it answers.
  if (!signals.length) {
    const bing = `https://www.bing.com/news/search?q=${q}&format=rss`
    signals = (await parseRss(bing, 'news')).signals
  }
  return signals
    .filter((signal) => sameNarrative(phrase, signal.body, phrase))
    .slice(0, 8)
}

/** Reddit JSON — usually reachable from Cloudflare Workers when Google RSS is not. */
async function fetchRedditNews(): Promise<RawSignal[]> {
  try {
    const res = await fetch(
      'https://www.reddit.com/r/internetculture+memes+viral+technology/hot.json?limit=25',
      {
        headers: {
          'User-Agent': REDDIT_UA,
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

function monitorError(error: string | undefined): string {
  if (!error) return '0 items'
  const status = error.match(/^RSS (\d+)/)?.[1]
  if (status) return `HTTP ${status}`
  if (error.startsWith('RSS empty')) return 'Empty or blocked'
  return error.slice(0, 180)
}

/** Fetch one feed and store item count, sample headline, and error on its row. */
export async function readNewsFeed(url: string): Promise<{
  signals: RawSignal[]
  error?: string
  monitorError: string | null
  sample: string | null
}> {
  const r = await parseRss(url, 'news', 32_000)
  const sample = r.signals[0]?.body?.slice(0, 180) ?? null
  const items = r.signals.length
  const note = items ? null : monitorError(r.error)
  try {
    await recordRssProbe(url, {
      ok: items > 0,
      items,
      error: note,
      sample,
    })
  } catch {
    /* monitor write must not fail ingest */
  }
  return { signals: r.signals, error: r.error, monitorError: note, sample }
}

async function newsFeedUrls(): Promise<string[]> {
  try {
    return await listEnabledRssUrls()
  } catch {
    return NEWS_FEEDS
  }
}

/** Google News RSS — fallback when the feed table is empty. */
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
  /** Set when the scheduled feed was blocked and another source filled the tick. */
  skipped?: string
}

async function fetchLightSource(
  slot: number,
  feeds: string[],
): Promise<NewsBatch> {
  if (slot === 0) {
    const reddit = (await fetchRedditNews()).slice(0, 12)
    return {
      signals: reddit,
      error: reddit.length ? undefined : 'Reddit returned 0 items',
    }
  }
  if (slot === 1) {
    const hn = (await fetchHnNews()).slice(0, 12)
    return { signals: hn, error: hn.length ? undefined : 'HN returned 0 items' }
  }
  const url = feeds[slot - 2]
  if (!url) return { signals: [], error: 'News slot out of range' }
  const r = await readNewsFeed(url)
  return {
    signals: r.signals.slice(0, 12),
    error: r.signals.length ? undefined : r.error,
  }
}

export async function fetchNewsSignals(): Promise<RawSignal[]> {
  const batch = await fetchNewsBatch()
  return batch.signals
}

export async function fetchNewsBatch(opts?: {
  light?: boolean
}): Promise<NewsBatch> {
  // Cron gets one source. Parsing every feed in one invoke exceeds the
  // free-plan 10ms CPU limit.
  if (opts?.light) {
    const feeds = await newsFeedUrls()
    const sources = 2 + feeds.length
    const slot = Math.floor(Date.now() / (5 * 60_000)) % sources
    const primary = await fetchLightSource(slot, feeds)
    if (primary.signals.length) return primary
    // One other source. Google 503s the worker; failing the whole tick
    // leaves the board with no new headlines.
    const bbcSlot = 2 + feeds.findIndex((u) => u.includes('bbci.co.uk'))
    const fallbackSlot =
      bbcSlot >= 2 && slot !== bbcSlot ? bbcSlot : slot === 1 ? -1 : 1
    if (fallbackSlot < 0) return primary
    const fallback = await fetchLightSource(fallbackSlot, feeds)
    if (fallback.signals.length) {
      return {
        signals: fallback.signals,
        skipped: primary.error ?? 'primary feed returned 0 items',
      }
    }
    return {
      signals: [],
      error: primary.error ?? fallback.error ?? 'News feeds returned 0 items',
    }
  }
  // Prefer Worker-reachable JSON sources first — Google RSS often returns empty
  // shells from Cloudflare IPs and burns the request budget.
  const [reddit, hn, feeds] = await Promise.all([
    fetchRedditNews(),
    fetchHnNews(),
    newsFeedUrls(),
  ])
  const errors: string[] = []
  const rssBatches = await Promise.all(
    feeds.map(async (u) => {
      const r = await readNewsFeed(u)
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
