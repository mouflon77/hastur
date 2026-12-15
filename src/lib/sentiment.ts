import type { NarrativeStage, SentimentBand, SignalSource } from '#/data/types'
import { storyCopyKey, uniqueStories } from '#/lib/storyLinks'
import { evaluateMemeFit } from '#/modules/index/lore'

/** Posts tightening onto one meaning. Rising means people are converging. */
export const SIGNAL_TIP =
  'Semantic convergence. Posts are tightening onto the same meaning even when the words differ. A rising number means people are converging.'

/** Niche frame showing up in mainstream news and YouTube. Above 1 has left its bubble. */
export const FRINGE_TIP =
  'Fringe leak. How far a niche frame has spread into mainstream news and YouTube versus its usual level on X. Above 1 means it has left its bubble.'

/** Engagement pace versus these posts' own history. 1 is normal. */
export const VELOCITY_TIP =
  'Abnormal velocity. How many times faster this story is being engaged with than these posts usually are. 1 is normal. 5.5 means 5.5× their usual pace.'

export const R0_TIP =
  'Reproduction number, R₀. Under 1 dies inside its bubble, 1 to 2 simmers, above 2 is an outbreak.'

export const EMBED_MODEL = 'gemini-embedding-001'
export const EMBED_DIM = 256

const VARIANCE_EPS = 1e-4
const HOUR_MS = 3600_000
const MINUTE_MS = 60_000

export const FRINGE_FRAMES: Array<{ id: string; phrases: string[] }> = [
  { id: 'coverup', phrases: ['cover-up', 'coverup', 'false flag'] },
  { id: 'deep-state', phrases: ['deep state', 'globalist', 'new world order'] },
  { id: 'hoax', phrases: ['hoax', 'psyop', 'psy-op', 'crisis actor'] },
  { id: 'rigged', phrases: ['rigged election', 'stolen election', "the media won't"] },
]

const LANE_TAG = /^(viral-rise|discover|search)$/i

export type SentimentTick = { t: number; engagement: number }

export type SentimentPost = {
  id: string
  source: SignalSource
  body: string
  entities: string[]
  engagement: number
  occurredAt: number
  createdAt: number
}

export function framesIn(body: string): string[] {
  const hay = body.toLowerCase()
  return FRINGE_FRAMES.filter((f) => f.phrases.some((p) => hay.includes(p))).map(
    (f) => f.id,
  )
}

export function median(values: number[]): number | null {
  const xs = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!xs.length) return null
  const mid = Math.floor(xs.length / 2)
  if (xs.length % 2) return xs[mid]!
  return (xs[mid - 1]! + xs[mid]!) / 2
}

/** Per-post abnormal velocity. Null when history is too thin. Capped at 20. */
export function abnormalVelocity(
  ticks: SentimentTick[],
  now = Date.now(),
): number | null {
  const sorted = ticks
    .filter((t) => Number.isFinite(t.t) && Number.isFinite(t.engagement))
    .sort((a, b) => a.t - b.t)
  const windowStart = now - 15 * MINUTE_MS
  const historical = sorted.filter((t) => t.t <= windowStart)
  const latest = sorted[sorted.length - 1]
  if (!latest || historical.length < 2) return null
  if (now - latest.t > 20 * MINUTE_MS) return null
  const anchor = historical[historical.length - 1]!
  const dtMin = (latest.t - anchor.t) / MINUTE_MS
  if (dtMin <= 0 || dtMin > 45) return null
  const current = (latest.engagement - anchor.engagement) / dtMin
  const rates: number[] = []
  for (let i = 1; i < historical.length; i++) {
    const d = (historical[i]!.t - historical[i - 1]!.t) / MINUTE_MS
    if (d <= 0 || d > 24 * 60) continue
    const rate = (historical[i]!.engagement - historical[i - 1]!.engagement) / d
    if (rate > 0) rates.push(rate)
  }
  const baseline = median(rates)
  if (baseline == null || baseline < 1e-6) return null
  return Math.min(20, Math.max(0, current / baseline))
}

export function topicVelocity(perPost: Array<number | null>): number | null {
  const xs = perPost.filter((n): n is number => n != null && Number.isFinite(n))
  const m = median(xs)
  return m == null ? null : Math.min(20, m)
}

/** Hours from peak engagement rate until it falls to half. */
export function halfLifeHours(ticks: SentimentTick[]): number | null {
  const sorted = ticks
    .filter((t) => Number.isFinite(t.t) && Number.isFinite(t.engagement))
    .sort((a, b) => a.t - b.t)
  if (sorted.length < 3) return null
  const rates: Array<{ t: number; rate: number }> = []
  for (let i = 1; i < sorted.length; i++) {
    const hours = (sorted[i]!.t - sorted[i - 1]!.t) / HOUR_MS
    if (hours <= 0) continue
    const perMin =
      (sorted[i]!.engagement - sorted[i - 1]!.engagement) / (hours * 60)
    rates.push({ t: sorted[i]!.t, rate: perMin })
  }
  if (rates.length < 2) return null
  let peakI = 0
  for (let i = 1; i < rates.length; i++) {
    if (rates[i]!.rate > rates[peakI]!.rate) peakI = i
  }
  const peak = rates[peakI]!.rate
  if (peak <= 0) return null
  for (let i = peakI + 1; i < rates.length; i++) {
    if (rates[i]!.rate <= peak / 2) {
      const hours = (rates[i]!.t - rates[peakI]!.t) / HOUR_MS
      if (hours > 0.05) return hours
    }
  }
  return null
}

export function centroidVariance(vectors: number[][]): number | null {
  if (vectors.length < 3) return null
  const dim = vectors[0]?.length ?? 0
  if (dim < 2) return null
  const centroid = new Array<number>(dim).fill(0)
  let used = 0
  for (const v of vectors) {
    if (v.length !== dim) continue
    used += 1
    for (let i = 0; i < dim; i++) centroid[i] += v[i]!
  }
  if (used < 3) return null
  for (let i = 0; i < dim; i++) centroid[i] /= used
  let sum = 0
  let n = 0
  for (const v of vectors) {
    if (v.length !== dim) continue
    let d = 0
    for (let i = 0; i < dim; i++) {
      const x = v[i]! - centroid[i]!
      d += x * x
    }
    sum += d
    n += 1
  }
  return n ? sum / n : null
}

/** S_conv = 1/var(now) − 1/var(previous hour). */
export function convergenceScore(
  nowVecs: number[][],
  prevVecs: number[][],
): number | null {
  const nowVar = centroidVariance(nowVecs)
  const prevVar = centroidVariance(prevVecs)
  if (nowVar == null || prevVar == null) return null
  return 1 / Math.max(nowVar, VARIANCE_EPS) - 1 / Math.max(prevVar, VARIANCE_EPS)
}

export function hourBucket(t: number): number {
  return Math.floor(t / HOUR_MS)
}

export function fringeRatio(
  posts: SentimentPost[],
  historicalAvg: Record<string, number>,
  now = Date.now(),
): number | null {
  const hour = hourBucket(now)
  const mainstream = posts.filter(
    (p) =>
      hourBucket(p.occurredAt) === hour &&
      (p.source === 'news' || p.source === 'youtube'),
  )
  const hits = new Map<string, number>()
  for (const post of mainstream) {
    for (const frame of framesIn(post.body)) {
      hits.set(frame, (hits.get(frame) ?? 0) + 1)
    }
  }
  if (!hits.size) return 0
  let best: number | null = null
  for (const [frame, count] of hits) {
    const avg = historicalAvg[frame]
    if (avg == null || avg <= 0) continue
    const ratio = count / avg
    if (best == null || ratio > best) best = ratio
  }
  return best
}

const GENERIC_ENTITIES = new Set([
  'official',
  'video',
  'videos',
  'music',
  'trailer',
  'trailers',
  'youtube',
  'new',
  'live',
  'topic',
  'news',
  'breaking',
  'ai',
  'crypto',
  'solana',
  'bitcoin',
  'world',
  'today',
  'watch',
  'full',
  'episode',
  'part',
  'first',
  'last',
  'next',
  'best',
  'top',
  'viral',
  'meme',
  'memes',
  'coin',
  'coins',
  'token',
  'update',
  'just',
  'now',
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'what',
  'when',
  'how',
  'why',
  'who',
])

function usableEntity(entity: string): string | null {
  const e = entity.trim().replace(/^[@#$]+/, '').toLowerCase()
  if (e.length <= 2 || LANE_TAG.test(e) || GENERIC_ENTITIES.has(e)) return null
  return e
}

export function sharesEntity(a: string[], b: string[]): boolean {
  const set = new Set<string>()
  for (const entity of a) {
    const e = usableEntity(entity)
    if (e) set.add(e)
  }
  if (!set.size) return false
  return b.some((entity) => {
    const e = usableEntity(entity)
    return e != null && set.has(e)
  })
}

const NEWS_AGGREGATOR =
  /(^|\.)google\.com$|(^|\.)bing\.com$|(^|\.)yahoo\.com$|(^|\.)news\.yahoo\.com$/i

/** Publisher behind a news post. BBC and Sky News are different outlets. */
export function newsOutlet(title: string, url?: string | null): string | null {
  const tail = title.match(/\s+[-–—]\s+([A-Z0-9][\w .&']{1,40})$/u)?.[1]?.trim()
  if (tail && !/^(news|video|live|watch)$/i.test(tail)) return tail
  if (!url) return null
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase()
    if (!host || NEWS_AGGREGATOR.test(host)) return null
    return host
  } catch {
    return null
  }
}

/**
 * One place a story appeared. Each news outlet is its own element.
 * X, YouTube, and TikTok stay one column each.
 */
export function bridgeElement(post: {
  source: string
  body?: string
  label?: string
  url?: string | null
}): { key: string; name: string } {
  if (post.source !== 'news') return { key: post.source, name: post.source }
  const outlet = newsOutlet(post.body || post.label || '', post.url)
  if (!outlet) return { key: 'news', name: 'news' }
  return { key: `news:${outlet.toLowerCase()}`, name: outlet }
}

const SOCIAL_SOURCES = new Set(['x', 'youtube', 'tiktok'])

export function isSocialSource(source: string): boolean {
  return SOCIAL_SOURCES.has(source)
}

export type BridgeWeight = {
  /** 1 when social and news share the story in the last hour. */
  flag: 0 | 1
  /** Applied to beta. 1 means no bridge. */
  multiplier: number
  outlets: number
  impressions: number
}

/**
 * A true bridge is social meeting news, on a shared entity, in the last hour.
 * More news outlets on that crossing, and a higher impression total, raise the
 * multiplier. Two news outlets alone do not bridge.
 */
export function bridgeWeight(posts: SentimentPost[], now = Date.now()): BridgeWeight {
  const none: BridgeWeight = { flag: 0, multiplier: 1, outlets: 0, impressions: 0 }
  const recent = posts.filter((p) => now - p.occurredAt <= HOUR_MS)
  const social = recent.filter((p) => isSocialSource(p.source))
  const news = recent.filter((p) => p.source === 'news')
  if (!social.length || !news.length) return none
  const outlets = new Set<string>()
  const seen = new Set<string>()
  let impressions = 0
  for (const socialPost of social) {
    for (const newsPost of news) {
      if (!sharesEntity(socialPost.entities, newsPost.entities)) continue
      outlets.add(bridgeElement(newsPost).key)
      for (const post of [socialPost, newsPost]) {
        if (seen.has(post.id)) continue
        seen.add(post.id)
        impressions += Math.max(0, post.engagement)
      }
    }
  }
  if (!outlets.size) return none
  const outletPart = Math.min(outlets.size, 4)
  const reach = Math.min(2, Math.log10(Math.max(impressions, 10)) / 2)
  const multiplier = Math.min(2.5, 1 + 0.25 * outletPart + 0.25 * reach)
  return { flag: 1, multiplier, outlets: outlets.size, impressions }
}

/** 1 when social and news share an entity in the last hour. */
export function bridgeFlag(posts: SentimentPost[], now = Date.now()): 0 | 1 {
  return bridgeWeight(posts, now).flag
}

const PRIOR_HALF_LIFE_H = 6

function tokenSet(body: string): Set<string> {
  const set = new Set<string>()
  for (const word of body.toLowerCase().split(/[^a-z0-9]+/)) {
    if (word.length > 3) set.add(word)
  }
  return set
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let shared = 0
  const [small, large] = a.size < b.size ? [a, b] : [b, a]
  for (const token of small) if (large.has(token)) shared += 1
  const union = a.size + b.size - shared
  return union ? shared / union : 0
}

export type IndexedPost = SentimentPost & { tokens: Set<string> }

export function indexPosts(posts: SentimentPost[]): IndexedPost[] {
  return posts.map((post) => ({ ...post, tokens: tokenSet(post.body) }))
}

const DEFAULT_SOURCE_BASELINE: Record<SignalSource, number> = {
  news: 12,
  x: 45,
  youtube: 260,
  tiktok: 100,
  sports: 12,
}

function baselineForSource(
  source: SignalSource,
  others: SentimentPost[],
): number {
  const sameSource = others
    .filter((post) => post.source === source && post.engagement > 0)
    .map((post) => post.engagement)
  if (sameSource.length >= 3) {
    return median(sameSource) ?? DEFAULT_SOURCE_BASELINE[source] ?? 12
  }
  const fallback = others.map((post) => post.engagement).filter((n) => n > 0)
  return (
    DEFAULT_SOURCE_BASELINE[source] ??
    median(fallback) ??
    12
  )
}

/**
 * First-look scores from the posts we have, compared with other recent news.
 * Uses per-source engagement baselines (so YouTube chart views are compared
 * against YouTube, not RSS), seeds single-source breaking stories above 0.00,
 * and applies meme-fit multipliers so music videos, trailers, promos, and
 * how-to articles stay in Early.
 */
export function immediateSentiment(input: {
  posts: SentimentPost[]
  corpus: IndexedPost[]
  now?: number
}): {
  sConv: number
  sFringe: number
  vAbn: number
  beta: number
  gamma: number
  r0: number
  band: SentimentBand
  bridge: 0 | 1
} {
  const now = input.now ?? Date.now()
  // Identical RSS copies share a headline and a minute. Counting each one
  // makes convergence, velocity, and R₀ look like an outbreak.
  const posts = uniqueStories(input.posts)
  const mine = new Set(posts.map((p) => p.id))
  const copyKeys = new Set(posts.map((post) => storyCopyKey(post)))
  const others = uniqueStories(
    input.corpus.filter(
      (post) => !mine.has(post.id) && !copyKeys.has(storyCopyKey(post)),
    ),
  )
  const combinedBody = posts.map((p) => p.body).join(' ')
  const clusterTokens = tokenSet(combinedBody)

  let pairSum = 0
  let pairN = 0
  for (let i = 0; i < posts.length; i++) {
    for (let j = i + 1; j < posts.length; j++) {
      pairSum += jaccard(tokenSet(posts[i]!.body), tokenSet(posts[j]!.body))
      pairN += 1
    }
  }
  const within = pairN ? pairSum / pairN : posts.length ? 0.55 : 0

  const myEntities = posts
    .flatMap((p) => p.entities)
    .map(usableEntity)
    .filter((e): e is string => e != null)

  const matched = others.filter(
    (post) =>
      sharesEntity(
        posts.flatMap((p) => p.entities),
        post.entities,
      ) || jaccard(clusterTokens, post.tokens) >= 0.22,
  )
  const cross = matched.length / Math.max(others.length, 1)
  const sConv = (within - 0.35) * 4 + cross * 6

  const pool = [...posts, ...matched]
  const mainstream = pool.filter(
    (post) => post.source === 'news' || post.source === 'youtube',
  ).length
  const niche = pool.filter((post) => post.source === 'x').length
  const sFringe = niche > 0 ? mainstream / niche : mainstream / (mainstream + 4)

  // Compute source-normalized velocity per post so YouTube views don't dwarf RSS
  const perPostVelocity = posts.map((post) => {
    const base = Math.max(1, baselineForSource(post.source, others))
    return Math.max(0.05, Math.max(post.engagement, 1) / base)
  })
  const rawVelocity =
    perPostVelocity.length > 0
      ? (median(perPostVelocity) ?? perPostVelocity[0]!)
      : 0.25
  const vAbn = Math.min(20, Math.max(0.05, rawVelocity))

  const rawEcho = matched.length + Math.max(posts.length - 1, 0)
  // Give a non-zero seed echo when a story has specific entities so a fresh
  // breaking story starts with a live Early R₀ (0.15–0.65) instead of 0.00.
  const entitySeed =
    myEntities.length >= 2 ? 0.55 : myEntities.length === 1 ? 0.35 : 0.15
  const echo = rawEcho > 0 ? rawEcho : posts.length > 0 ? entitySeed : 0

  const memeFit = evaluateMemeFit({
    title: posts[0]?.body ?? '',
    body: combinedBody,
  })
  const weight = bridgeWeight(posts, now)
  const beta =
    (echo / 25) *
    Math.min(8, Math.max(0.25, vAbn)) *
    weight.multiplier *
    memeFit.betaMultiplier
  const gamma = Math.log(2) / PRIOR_HALF_LIFE_H
  const r0 = beta / gamma
  const band: SentimentBand =
    r0 > 2 ? 'outbreak' : r0 >= 1 ? 'endemic' : 'controlled'

  return { sConv, sFringe, vAbn, beta, gamma, r0, band, bridge: weight.flag }
}

export function reproductionNumber(input: {
  vAbn: number | null
  newArrivals: number
  infected: number
  halfLife: number | null
}): {
  beta: number | null
  gamma: number | null
  r0: number | null
  band: SentimentBand | null
} {
  if (input.halfLife == null || input.halfLife <= 0) {
    return { beta: null, gamma: null, r0: null, band: null }
  }
  const v =
    input.vAbn == null ? 1 : Math.min(8, Math.max(0.25, input.vAbn))
  const beta = (input.newArrivals / Math.max(input.infected, 1)) * v
  const gamma = Math.log(2) / input.halfLife
  if (!Number.isFinite(gamma) || gamma <= 0) {
    return { beta, gamma: null, r0: null, band: null }
  }
  const r0 = beta / gamma
  if (!Number.isFinite(r0)) {
    return { beta, gamma, r0: null, band: null }
  }
  const band: SentimentBand =
    r0 > 2 ? 'outbreak' : r0 >= 1 ? 'endemic' : 'controlled'
  return { beta, gamma, r0, band }
}

export function stageForBand(band: SentimentBand | null): NarrativeStage | null {
  if (band === 'outbreak') return 'accelerating'
  if (band === 'endemic') return 'forming'
  if (band === 'controlled') return 'early'
  return null
}

/** Category audience over 7 days, floored at 50 once any posts exist. */
export function susceptibleCount(raw: number): number {
  if (raw <= 0) return 0
  return Math.max(50, raw)
}

export function formatSentiment(
  kind: 'signal' | 'fringe' | 'velocity' | 'r0',
  value: number | null | undefined,
): string {
  if (value == null || !Number.isFinite(value)) return '—'
  if (kind === 'velocity') {
    const n = Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(1)
    return `${n}×`
  }
  const abs = Math.abs(value)
  if (abs >= 100) return value.toFixed(0)
  if (abs >= 10) return value.toFixed(1)
  return value.toFixed(2)
}

export type GraphPost = {
  id: string
  source: SignalSource
  entities: string[]
  occurred_at: string
  label: string
  url?: string | null
  engagement?: number
}

export function graphPostsFrom(signals: Array<{
  id: string
  source: SignalSource
  body: string
  entities: string[]
  occurred_at: string
  url?: string | null
  engagement?: number
}>): GraphPost[] {
  return signals.slice(0, 24).map((s) => ({
    id: s.id,
    source: s.source,
    entities: s.entities,
    occurred_at: s.occurred_at,
    label: s.body.replace(/\s+/g, ' ').trim().slice(0, 160),
    url: s.url ?? null,
    engagement: s.engagement,
  }))
}
