/**
 * News + sports RSS ingest.
 * Today: Google News (+ Worker-safe fallbacks) + ESPN (sports).
 * Later: extra aggregators / feeds can be appended to the lists below.
 */
import { extractEntities } from '#/modules/ingest/trends'
import { sameNarrative } from '#/lib/storyLinks'
import { nextRssFeed, recordRssProbe } from '#/data/queries/rssFeeds'
import type { RawSignal } from '#/data/types'

/** A current browser string. Feeds that block the word "bot" still answer this. */
const READER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

/** Reddit asks for an identifiable client and blocks a generic browser string. */
const REDDIT_UA = 'hastur-pulse/1.0 (+https://hastur.mouflonover.workers.dev)'

function headersFor(url: string): HeadersInit {
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    host = ''
  }
  const reddit = host.endsWith('reddit.com')
  return {
    'User-Agent': reddit ? REDDIT_UA : READER_UA,
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Cache-Control': 'no-cache',
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Google News search from a datacenter often 503s. Bing serves the same query. */
function bingNewsUrl(url: string): string | null {
  try {
    const parsed = new URL(url)
    if (!parsed.hostname.endsWith('news.google.com')) return null
    const q = parsed.searchParams.get('q')
    if (q) return `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss`
    if (parsed.pathname.toUpperCase().includes('TECHNOLOGY')) {
      return 'https://www.bing.com/news/search?q=technology&format=rss'
    }
    return null
  } catch {
    return null
  }
}

async function fetchXml(url: string): Promise<{ xml?: string; error?: string }> {
  let last = 'fetch failed'
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await delay(700)
    try {
      const res = await fetch(url, {
        headers: headersFor(url),
        signal: AbortSignal.timeout(12000),
      })
      if (res.status === 429 || res.status === 502 || res.status === 503) {
        last = `RSS ${res.status} ${url.slice(0, 60)}`
        continue
      }
      if (!res.ok) return { error: `RSS ${res.status} ${url.slice(0, 60)}` }
      return { xml: await res.text() }
    } catch (e) {
      last = e instanceof Error ? e.message : String(e)
    }
  }
  return { error: last }
}

function decodeXml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n)
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : _
    })
    .trim()
}

async function parseRss(
  url: string,
  source: 'news' | 'sports',
  maxChars = 80_000,
): Promise<{ signals: RawSignal[]; error?: string }> {
  try {
    let fetched = await fetchXml(url)
    if (!fetched.xml) {
      const alt = bingNewsUrl(url)
      if (alt) fetched = await fetchXml(alt)
    }
    if (!fetched.xml) return { signals: [], error: fetched.error }
    const xml = fetched.xml.slice(0, maxChars)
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

async function feedDueNext(): Promise<string | null> {
  try {
    const feed = await nextRssFeed()
    if (feed) return feed.url
  } catch {
    /* table missing — use the static list below */
  }
  return NEWS_FEEDS[0] ?? null
}

/** Google News RSS — fallback when the feed table is empty. */
const NEWS_FEEDS = [
  'https://news.google.com/rss/search?q=viral+OR+meme+OR+internet+culture&hl=en-US&gl=US&ceid=US:en',
  'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en',
  'https://feeds.bbci.co.uk/news/rss.xml',
  'https://feeds.bbci.co.uk/news/technology/rss.xml',
  'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml',
  'https://www.theguardian.com/technology/rss',
  'https://www.theverge.com/rss/index.xml',
  'https://feeds.npr.org/1019/rss.xml',
  'https://feeds.arstechnica.com/arstechnica/index',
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
  /** Feed URL read on this pass. The next pass takes a different feed. */
  feed?: string
}

/**
 * One enabled feed per pass: the one checked least recently.
 * Cron and a manual run share that queue, so a burst never hits every publisher.
 */
async function fetchNextRssFeed(): Promise<NewsBatch> {
  const url = await feedDueNext()
  if (!url) return { signals: [], error: 'No RSS feeds are turned on' }
  const r = await readNewsFeed(url)
  return {
    signals: r.signals.slice(0, 24),
    feed: url,
    error: r.signals.length ? undefined : r.error,
  }
}

export async function fetchNewsSignals(): Promise<RawSignal[]> {
  const batch = await fetchNewsBatch()
  return batch.signals
}

export async function fetchNewsBatch(_opts?: {
  light?: boolean
}): Promise<NewsBatch> {
  return fetchNextRssFeed()
}

export async function fetchSportsSignals(): Promise<RawSignal[]> {
  const batches = await Promise.all(
    SPORTS_FEEDS.map(async (u) => (await parseRss(u, 'sports')).signals),
  )
  return batches.flat()
}
