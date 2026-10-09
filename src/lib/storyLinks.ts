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
