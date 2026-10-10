import type { BadgeSource, SignalSource } from '#/data/types'
import { isRedditSignal } from '#/lib/reddit'

/** Title-case glue and creator-format words. A person or channel is not the story. */
const STOP = new Set([
  'this', 'that', 'with', 'from', 'have', 'your', 'just', 'about', 'after',
  'before', 'they', 'them', 'their', 'what', 'when', 'where', 'which', 'while',
  'been', 'being', 'were', 'will', 'would', 'could', 'should', 'there', 'here',
  'into', 'over', 'under', 'than', 'then', 'also', 'only', 'very', 'more',
  'most', 'some', 'such', 'other', 'still', 'even', 'like', 'make', 'made',
  'much', 'many', 'news', 'live', 'video', 'says', 'said', 'watch', 'watching',
  'reacts', 'react', 'reaction', 'responds', 'response', 'stream', 'streaming',
  'clips', 'clip', 'official', 'channel', 'because', 'these', 'those', 'does',
  'dont', 'going', 'gonna', 'really', 'right', 'place', 'years', 'year',
  'today', 'tomorrow', 'yesterday', 'update', 'updates', 'breaking', 'https',
  'http', 'www', 'com', 'people', 'thing', 'things', 'something', 'anything',
  'everything', 'nothing', 'first', 'last', 'next', 'week', 'time', 'game',
  'games', 'show', 'know', 'think', 'want', 'need', 'look', 'looks', 'take',
  'took', 'come', 'came', 'good', 'best', 'worst',
])

export type StoryLink = {
  id: string
  source: SignalSource
  badge: BadgeSource
  title: string
  url: string | null
  occurred_at: string
}

/** Drop "— Asmongold TV" so the channel is not treated as the subject. */
export function stripCreator(text: string): string {
  return text
    .replace(/\s+[—–|]\s+.+$/u, '')
    .replace(/\s+-\s+[A-Z][\w .']{0,40}$/u, '')
    .replace(/\s+via\s+@?\w+\s*$/i, '')
    .trim()
}

function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3)
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2)
  if (word.length > 4 && word.endsWith('s') && !word.endsWith('ss')) {
    return word.slice(0, -1)
  }
  return word
}

/** Situation words. One name (Asmongold, Blizzard alone) is not enough. */
export function contentTokens(text: string): Set<string> {
  const set = new Set<string>()
  const stripped = stripCreator(text).toLowerCase()
  for (const raw of stripped.split(/[^a-z0-9]+/)) {
    if (raw.length <= 3 || STOP.has(raw)) continue
    const stemmed = stem(raw)
    const word = stemmed.length <= 3 ? raw : stemmed
    if (STOP.has(word)) continue
    set.add(word)
  }
  return set
}

function sharedTokens(anchor: string, candidate: string): Set<string> {
  const a = contentTokens(anchor)
  const b = contentTokens(candidate)
  const shared = new Set<string>()
  for (const token of a) if (b.has(token)) shared.add(token)
  return shared
}

const NAME_PHRASE =
  /\b([A-Z][a-z]+(?:\s+(?:of|the|and|de|van)\s+[A-Z][a-z]+|\s+[A-Z][a-z]+){1,3})\b/g

/**
 * The named subject, not the headline filler and not the channel.
 * "Lindsay Clancy" is the subject. "internet culture" is not.
 * A trailing "— Asmongold TV" is already stripped.
 */
export function subjectPhrase(text: string): string | null {
  const stripped = stripCreator(text)
  const phrases = [...stripped.matchAll(NAME_PHRASE)]
    .map((match) => match[1]?.trim())
    .filter((phrase): phrase is string => Boolean(phrase))
  if (!phrases.length) return null
  return [...phrases].sort(
    (a, b) => a.split(/\s+/).length - b.split(/\s+/).length || b.length - a.length,
  )[0]!
}

/** Same headline, ignoring creator suffix, punctuation, and case. */
export function normalizeHeadline(text: string): string {
  return stripCreator(text)
    .toLowerCase()
    .replace(/&amp;/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function containsPhrase(text: string, phrase: string): boolean {
  const hay = text.toLowerCase()
  return phrase
    .toLowerCase()
    .split(/\s+/)
    .every((token) => token.length > 2 && hay.includes(token))
}

/**
 * Same situation.
 * A multi-word name (Lindsay Clancy) is enough. A channel or one noun is not:
 * that still needs two shared situation words, so one creator's other videos stay out.
 */
export function sameNarrative(
  anchor: string,
  candidate: string,
  mustTouch?: string,
): boolean {
  const left = normalizeHeadline(anchor)
  const right = normalizeHeadline(candidate)
  if (left.length > 0 && left === right) return true
  const focus = mustTouch ?? anchor
  const phrase = subjectPhrase(focus)
  if (phrase) return containsPhrase(candidate, phrase)
  return sharedTokens(focus, candidate).size >= 2
}

/** Words that identify the subject, for a narrow candidate lookup. */
export function distinctiveTokens(text: string, limit = 4): string[] {
  const phrase = subjectPhrase(text)
  if (phrase) {
    return phrase
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 2)
      .slice(0, limit)
  }
  return [...contentTokens(text)]
    .sort((a, b) => b.length - a.length || a.localeCompare(b))
    .slice(0, limit)
}

/** Slug material from the situation, not the creator name. */
export function subjectKey(text: string): string {
  return distinctiveTokens(text, 3).join(' ')
}

export function postsOnNarrative<T extends { body: string; engagement?: number }>(
  anchorText: string,
  posts: T[],
): T[] {
  const kept = posts.filter((post) => sameNarrative(anchorText, post.body))
  if (kept.length) return kept
  const ranked = [...posts].sort(
    (a, b) =>
      sharedTokens(anchorText, b.body).size -
        sharedTokens(anchorText, a.body).size ||
      (b.engagement ?? 0) - (a.engagement ?? 0),
  )
  const best = ranked[0]
  return best ? [best] : []
}

export function storyTimeLabel(iso: string): string {
  const t = new Date(iso)
  if (Number.isNaN(t.getTime())) return ''
  return t.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

const AGGREGATOR_HOST =
  /(^|\.)google\.com$|(^|\.)bing\.com$|(^|\.)yahoo\.com$|(^|\.)news\.yahoo\.com$/i

const TRACKING_PARAM =
  /^(?:utm_[a-z0-9_]+|ocid|cvid|ncid|srsltid|fbclid|gclid|oc|ref)$/i

/**
 * Publisher URL with tracking removed.
 * Google News and Bing click links are not stable, so they do not count.
 * A site homepage is not an article either.
 */
export function canonicalArticleUrl(raw: string | null | undefined): string | null {
  const safe = safeHttpUrl(raw)
  if (!safe) return null
  let parsed: URL
  try {
    parsed = new URL(safe)
  } catch {
    return null
  }
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase()
  if (AGGREGATOR_HOST.test(host)) {
    const inner = parsed.searchParams.get('url')
    return inner ? canonicalArticleUrl(inner) : null
  }
  for (const key of [...parsed.searchParams.keys()]) {
    if (TRACKING_PARAM.test(key)) parsed.searchParams.delete(key)
  }
  parsed.hash = ''
  if (parsed.pathname.replace(/\/$/, '').length < 8) return null
  const path = parsed.pathname.replace(/\/$/, '')
  const query = parsed.searchParams.toString()
  return `${parsed.protocol}//${host}${path}${query ? `?${query}` : ''}`
}

/** Publisher suffix on the headline. " - BBC" is an outlet. A bare title is not. */
function titleOutlet(text: string): string {
  const tail = text.match(/\s+[-–—]\s+([A-Z0-9][\w .&']{1,40})$/u)?.[1]?.trim()
  if (!tail || /^(news|video|live|watch)$/i.test(tail)) return ''
  return tail.toLowerCase()
}

export type StoryIdentity = {
  id?: string
  source?: string
  source_id?: string
  title?: string
  body?: string
  url?: string | null
  occurred_at?: string
  occurredAt?: number
}

/** The minute the item was published, so a later update can still be its own row. */
export function storyMinute(item: {
  occurred_at?: string
  occurredAt?: number
}): string {
  const ms =
    item.occurred_at != null && item.occurred_at !== ''
      ? new Date(item.occurred_at).getTime()
      : item.occurredAt
  if (ms == null || !Number.isFinite(ms)) return ''
  return new Date(Math.floor(ms / 60_000) * 60_000).toISOString()
}

/**
 * One published item.
 * The same headline at the same minute is one story, even when the feed
 * hands back a new tracking link. "Headline - BBC" and "Headline - CNN"
 * stay separate. A headline too short to identify stays tied to its own id.
 */
export function storyCopyKey(item: StoryIdentity): string {
  const minute = storyMinute(item)
  // X, YouTube, and TikTok posts are separate even when the words match.
  // News and sports RSS is where one article comes back under a new link.
  if (item.source !== 'news' && item.source !== 'sports') {
    return `keep:${item.source ?? ''}:${item.id ?? item.source_id ?? ''}|${minute}`
  }
  const text = (item.title ?? item.body ?? '').replace(/\s+/g, ' ').trim()
  const headline = normalizeHeadline(text)
  if (headline.length < 8) {
    return `id:${item.id ?? item.source_id ?? headline}|${minute}`
  }
  return `${item.source ?? ''}|${headline}|${titleOutlet(text)}|${minute}`
}

/** Keep one row per published item. A repeated RSS copy does not count again. */
export function uniqueStories<T extends StoryIdentity & { engagement?: number }>(
  items: T[],
): T[] {
  const seen = new Map<string, number>()
  const out: T[] = []
  for (const item of items) {
    const key = storyCopyKey(item)
    const at = seen.get(key)
    if (at == null) {
      seen.set(key, out.length)
      out.push(item)
      continue
    }
    const prev = out[at]
    if (prev && (item.engagement ?? 0) > (prev.engagement ?? 0)) out[at] = item
  }
  return out
}

export function safeHttpUrl(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
  } catch {
    /* ignore */
  }
  return null
}

export function toStoryLink(signal: {
  id: string
  source: SignalSource
  source_id?: string | null
  body: string
  url: string | null
  occurred_at: string
}): StoryLink {
  return {
    id: signal.id,
    source: signal.source,
    badge: isRedditSignal(signal) ? 'reddit' : signal.source,
    title: signal.body.replace(/\s+/g, ' ').trim().slice(0, 180) || 'Untitled',
    url: safeHttpUrl(signal.url),
    occurred_at: signal.occurred_at,
  }
}

const SOURCE_RANK: Record<string, number> = { news: 0, youtube: 1, x: 2 }

export function sortStoryLinks<T extends { source: SignalSource; occurred_at: string }>(
  links: T[],
): T[] {
  return [...links].sort((a, b) => {
    const rank = (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9)
    if (rank !== 0) return rank
    return new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime()
  })
}
