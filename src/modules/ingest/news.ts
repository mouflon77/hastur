/**
 * News + sports RSS ingest.
 * Today: Google News (+ Worker-safe fallbacks) + ESPN (sports).
 * Later: extra aggregators / feeds can be appended to the lists below.
 */

import { nextRssFeed, recordRssProbe } from '#/data/queries/rssFeeds'
import type { RawSignal } from '#/data/types'
import {
  canonicalArticleUrl,
  sameNarrative,
  storyCopyKey,
  uniqueStories,
} from '#/lib/storyLinks'
import { extractEntities } from '#/modules/ingest/trends'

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

function feedHasItems(xml: string): boolean {
  return /<item[\s>]/i.test(xml) || /<entry[\s>]/i.test(xml)
}

/**
 * Google News RSS returns HTTP 503 and a "Sorry" page to the Worker.
 * Bing's news RSS is the stand-in, with two limits seen from that network:
 * an OR query comes back as an empty channel, and the word "technology"
 * comes back as a JavaScript wall. Split OR clauses, and ask Bing for "tech".
 */
function bingFallbacks(url: string): string[] {
  try {
    const parsed = new URL(url)
    if (!parsed.hostname.endsWith('news.google.com')) return []
    const q = parsed.searchParams.get('q')
    const queries = q
      ? q.split(/\s+OR\s+/i).map((part) => part.trim()).filter(Boolean)
      : parsed.pathname.toUpperCase().includes('TECHNOLOGY')
        ? ['tech']
        : []
    return queries.map(
      (part) =>
        `https://www.bing.com/news/search?q=${encodeURIComponent(part)}&format=rss`,
    )
  } catch {
    return []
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
    if (!fetched.xml || !feedHasItems(fetched.xml)) {
      const parts: string[] = []
      for (const alt of bingFallbacks(url)) {
        const next = await fetchXml(alt)
        if (next.xml && feedHasItems(next.xml)) parts.push(next.xml)
      }
      if (parts.length) fetched = { xml: parts.join('\n') }
      else if (!fetched.xml) return { signals: [], error: fetched.error }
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
    const signals = uniqueStories(
      items.map((m, i) => {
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
        const cleanLink = link ? decodeXml(link) : null
        const article = canonicalArticleUrl(cleanLink)
        const occurred_at = Number.isNaN(occurred.getTime())
          ? new Date().toISOString()
          : occurred.toISOString()
        // Feed links from Google News and Bing change every fetch. The headline
        // and minute stay put, so a repeat of this article updates one row.
        const source_id =
          article ??
          `copy:${storyCopyKey({ source, body: cleanTitle, occurred_at })}`
        return {
          source,
          source_id,
          body: cleanTitle,
          url: article ?? cleanLink,
          entities: extractEntities(cleanTitle),
          engagement: Math.max(1, 20 - i),
          occurred_at,
        }
      }),
    )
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
  if (!signals.length) {
    const bing = `https://www.bing.com/news/search?q=${q}&format=rss`
    signals = (await parseRss(bing, 'news')).signals
  }
  return uniqueStories(signals)
    .filter((signal) => sameNarrative(phrase, signal.body, phrase))
    .slice(0, 8)
}

/**
 * Desk top-30 ticker news search — cashtag / token only (no name or topic OR).
 */
export async function searchNewsForTicker(
  symbol: string,
  _name?: string,
): Promise<RawSignal[]> {
  const sym = symbol.trim().replace(/^\$/, '')
  if (sym.length < 2) return []
  const phrase = `$${sym}`
  const q = encodeURIComponent(phrase)
  const google = `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`
  let { signals } = await parseRss(google, 'news')
  if (!signals.length) {
    const bing = `https://www.bing.com/news/search?q=${q}&format=rss`
    signals = (await parseRss(bing, 'news')).signals
  }
  return uniqueStories(signals).slice(0, 8)
}

/** Reddit search RSS for a Desk ticker (stored as news, same as other Reddit feeds). */
export async function searchRedditForTicker(
  symbol: string,
): Promise<RawSignal[]> {
  const sym = symbol.trim().replace(/^\$/, '')
  if (sym.length < 2) return []
  const url = `https://www.reddit.com/search.rss?q=${encodeURIComponent(`$${sym}`)}&sort=new&t=day`
  const { signals } = await parseRss(url, 'news')
  return uniqueStories(signals).slice(0, 8)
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

async function feedDueNext(opts?: {
  redditOnly?: boolean
}): Promise<{ url: string; name: string } | null> {
  try {
    const feed = await nextRssFeed(opts)
    if (feed) return { url: feed.url, name: feed.name }
  } catch {
    /* table missing — use the static list below */
  }
  const fallback =
    opts?.redditOnly === true
      ? NEWS_FEEDS.find((u) => u.includes('reddit.com'))
      : opts?.redditOnly === false
        ? NEWS_FEEDS.find((u) => !u.includes('reddit.com'))
        : NEWS_FEEDS[0]
  return fallback ? { url: fallback, name: fallback } : null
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
  feedName?: string
}

/**
 * One enabled feed per pass: the one checked least recently.
 * Cron and a manual run share that queue, so a burst never hits every publisher.
 */
async function fetchNextRssFeed(opts?: {
  redditOnly?: boolean
}): Promise<NewsBatch> {
  const next = await feedDueNext(opts)
  if (!next) return { signals: [], error: 'No RSS feeds are turned on' }
  const r = await readNewsFeed(next.url)
  return {
    signals: r.signals.slice(0, 24),
    feed: next.url,
    feedName: next.name,
    error: r.signals.length ? undefined : r.error,
  }
}

export async function fetchNewsSignals(): Promise<RawSignal[]> {
  const batch = await fetchNewsBatch()
  return batch.signals
}

export async function fetchNewsBatch(opts?: {
  light?: boolean
  redditOnly?: boolean
}): Promise<NewsBatch> {
  return fetchNextRssFeed({ redditOnly: opts?.redditOnly })
}

export async function fetchRedditBatch(_opts?: {
  light?: boolean
}): Promise<NewsBatch> {
  return fetchNextRssFeed({ redditOnly: true })
}

export async function fetchSportsSignals(): Promise<RawSignal[]> {
  const batches = await Promise.all(
    SPORTS_FEEDS.map(async (u) => (await parseRss(u, 'sports')).signals),
  )
  return batches.flat()
}
