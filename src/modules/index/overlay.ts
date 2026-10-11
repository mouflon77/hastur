import type { Launch, SentimentBand, Signal, SignalSource } from '#/data/types'
import { type GraphPost, graphPostsFrom } from '#/lib/sentiment'
import {
  type StoryLink,
  sortStoryLinks,
  storyCopyKey,
  toStoryLink,
  uniqueStories,
} from '#/lib/storyLinks'
import { isStubPrice } from '#/modules/chain/prices'
import { isDemoLaunch } from '#/modules/index/demoLaunch'

export type OverlayPoint = {
  /** unix ms */
  t: number
  /** virality weight in this bucket (engagement / mention mass) */
  mentions: number
  /** USD price if known for this bucket */
  price_usd: number | null
}

export type NarrativeOverlay = {
  launch: Launch | null
  isDemo: boolean
  priceSource: 'geckoterminal' | 'ticks' | 'none' | 'demo'
  mentionSource: 'engagement_ticks' | 'signals' | 'synthetic' | 'empty'
  points: OverlayPoint[]
  latestPriceUsd: number | null
  signalCount: number
  sources: SignalSource[]
  /** Linked posts for the bridge graph. Capped. */
  posts: GraphPost[]
  /** News and posts that make up this story, with outbound links. */
  storyLinks: StoryLink[]
  /** Other coverage of this subject, including a live news search when the library is thin. */
  relatedLinks: StoryLink[]
  /** Scores after related coverage is counted. Null when nothing new was found. */
  spread: {
    s_conv: number
    s_fringe: number
    v_abn: number
    r0: number
    sentiment_band: SentimentBand
    bridge: boolean
  } | null
}

type PriceSample = { t: number; price_usd: number }
export type EngagementSample = {
  t: number
  engagement: number
  /** When set, buckets sum last-per-signal so narratives show total mention mass. */
  signalId?: string
}

/**
 * Build virality series:
 * 1) engagement ticks from Refresh / 5m mention passes (best)
 * 2) else one point per signal at occurred_at (only if recent)
 * 3) if still a single point, hold that level so the chart can draw a line
 *    without pretending the story climbed
 *
 * Bucket size adapts: 5m (<6h) → 1h (<72h) → 1d (≥72h)
 * Within a bucket: last sample per signal, then sum — so mass can peak and fall.
 */
export function buildMentionSeries(
  signals: Signal[],
  engagementTicks: EngagementSample[] = [],
): { points: OverlayPoint[]; source: NarrativeOverlay['mentionSource'] } {
  const now = Date.now()
  const RECENT_MS = 6 * 3600_000

  if (engagementTicks.length >= 1) {
    const samples = engagementTicks
      .filter((t) => Number.isFinite(t.t))
      .sort((a, b) => a.t - b.t)
    const last = samples[samples.length - 1]!.t
    const first = samples[0]!.t
    const spanGuess = Math.max(1, last - first)
    const trimmed =
      spanGuess > 72 * 3600_000 && samples.length >= 2
        ? samples.filter((s) => last - s.t <= 72 * 3600_000)
        : samples

    const span = Math.max(
      1,
      (trimmed[trimmed.length - 1]?.t ?? now) - (trimmed[0]?.t ?? now),
    )
    const step = bucketMs(span)
    const buckets = new Map<number, Map<string, number>>()
    for (const tick of trimmed) {
      const b = Math.floor(tick.t / step) * step
      const key = tick.signalId ?? '_all'
      let per = buckets.get(b)
      if (!per) {
        per = new Map()
        buckets.set(b, per)
      }
      // Last write in the bucket wins — fall after peak is preserved.
      per.set(key, Math.max(0, tick.engagement))
    }
    let points: OverlayPoint[] = [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([t, per]) => ({
        t,
        mentions: [...per.values()].reduce((sum, n) => sum + n, 0),
        price_usd: null,
      }))

    if (points.length === 1) {
      points = holdLevel(points[0]!, now)
      return { points, source: 'synthetic' }
    }
    return { points, source: 'engagement_ticks' }
  }

  if (signals.length === 0) {
    return { points: [], source: 'empty' }
  }

  const buckets = new Map<number, number>()
  for (const s of signals) {
    const ms = new Date(s.occurred_at).getTime()
    if (!Number.isFinite(ms)) continue
    const t = now - ms > RECENT_MS ? now : ms
    const step = 5 * 60_000
    const b = Math.floor(t / step) * step
    const weight = Math.max(1, Number(s.engagement) || 1)
    buckets.set(b, (buckets.get(b) ?? 0) + weight)
  }

  let points: OverlayPoint[] = [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, mentions]) => ({ t, mentions, price_usd: null }))

  if (points.length === 1) {
    points = holdLevel(points[0]!, now)
    return { points, source: 'synthetic' }
  }

  return {
    points,
    source: points.length ? 'signals' : 'empty',
  }
}

function bucketMs(spanMs: number) {
  if (spanMs < 6 * 3600_000) return 5 * 60_000 // 5 minutes — match ingest cadence
  if (spanMs < 72 * 3600_000) return 60 * 60_000 // 1 hour
  return 24 * 3600_000 // 1 day
}

/** One sample is a level, not a climb. Two points keep the chart drawable. */
function holdLevel(end: OverlayPoint, now: number): OverlayPoint[] {
  const endT = Math.max(end.t, now)
  const startT = endT - 45 * 60_000
  return [
    { t: startT, mentions: end.mentions, price_usd: null },
    { t: endT, mentions: end.mentions, price_usd: null },
  ]
}

/** Last two real impression buckets. A single sample is no change. */
export function impressionDirection(
  points: OverlayPoint[],
): 'up' | 'down' | 'flat' {
  if (points.length < 2) return 'flat'
  const last = points[points.length - 1]!.mentions
  const prev = points[points.length - 2]!.mentions
  if (last === prev) return 'flat'
  return last > prev ? 'up' : 'down'
}

export function mergeOverlaySeries(
  mentions: OverlayPoint[],
  prices: PriceSample[],
): OverlayPoint[] {
  const times = new Set<number>([
    ...mentions.map((m) => m.t),
    ...prices.map((p) => p.t),
  ])
  if (times.size === 0) return []

  const mentionAt = new Map(mentions.map((m) => [m.t, m.mentions]))
  const sortedPrices = [...prices].sort((a, b) => a.t - b.t)
  const sortedMentions = [...mentions].sort((a, b) => a.t - b.t)

  function priceAt(t: number): number | null {
    if (sortedPrices.length === 0) return null
    let best: number | null = null
    for (const p of sortedPrices) {
      if (p.t <= t) best = p.price_usd
      else break
    }
    return best
  }

  function mentionAtOrCarry(t: number): number {
    if (mentionAt.has(t)) return mentionAt.get(t)!
    let best = 0
    for (const m of sortedMentions) {
      if (m.t <= t) best = m.mentions
      else break
    }
    return best
  }

  return [...times]
    .sort((a, b) => a - b)
    .map((t) => ({
      t,
      mentions: mentionAtOrCarry(t),
      price_usd: priceAt(t),
    }))
}

export async function buildNarrativeOverlay(input: {
  signals: Signal[]
  launch: Launch | null
  ticks: Array<{ price_usd: number; observed_at: string }>
  engagementTicks?: EngagementSample[]
  /** Skip GeckoTerminal — archived / highest shelves conserve API credits. */
  fetchLivePrice?: boolean
  related?: StoryLink[]
}): Promise<NarrativeOverlay> {
  const signals = uniqueStories(input.signals)
  const launch = input.launch
  const ticks = input.ticks
  const keepIds = new Set(signals.map((s) => s.id))
  const engagementTicks = (input.engagementTicks ?? []).filter(
    (tick) => !tick.signalId || keepIds.has(tick.signalId),
  )
  const sources = [...new Set(signals.map((s) => s.source))]
  const sourceKeys = new Set(signals.map((s) => storyCopyKey(s)))
  const storyLinks = sortStoryLinks(uniqueStories(signals.map(toStoryLink))).slice(0, 20)
  const relatedLinks = uniqueStories(input.related ?? []).filter(
    (link) => !sourceKeys.has(storyCopyKey(link)),
  )
  const posts = [
    ...graphPostsFrom(signals),
    ...relatedLinks.map((link) => ({
      id: link.id,
      source: link.source,
      entities: [] as string[],
      occurred_at: link.occurred_at,
      label: link.title,
      url: link.url,
    })),
  ].slice(0, 24)
  const { points: mentions, source: mentionSource } = buildMentionSeries(
    signals,
    engagementTicks,
  )

  if (!launch) {
    return {
      launch: null,
      isDemo: false,
      priceSource: 'none',
      mentionSource,
      points: mentions,
      latestPriceUsd: null,
      signalCount: signals.length,
      sources,
      posts,
      storyLinks,
      relatedLinks,
      spread: null,
    }
  }

  if (isDemoLaunch(launch)) {
    return {
      launch,
      isDemo: true,
      priceSource: 'demo',
      mentionSource,
      points: mentions,
      latestPriceUsd: null,
      signalCount: signals.length,
      sources,
      posts,
      storyLinks,
      relatedLinks,
      spread: null,
    }
  }

  let prices: PriceSample[] = []
  let priceSource: NarrativeOverlay['priceSource'] = 'none'

  if (ticks.length > 0) {
    prices = ticks
      .map((t) => ({
        t: new Date(t.observed_at).getTime(),
        price_usd: Number(t.price_usd),
      }))
      .filter(
        (t) =>
          Number.isFinite(t.t) &&
          t.price_usd > 0 &&
          !isStubPrice(launch.address, t.price_usd),
      )
      .sort((a, b) => a.t - b.t)
    if (prices.length) priceSource = 'ticks'
  }

  const points = mergeOverlaySeries(mentions, prices)
  const latestPriceUsd =
    prices.length > 0 ? prices[prices.length - 1]!.price_usd : null

  return {
    launch,
    isDemo: false,
    priceSource,
    mentionSource,
    points,
    latestPriceUsd,
    signalCount: signals.length,
    sources,
    posts,
    storyLinks,
    relatedLinks,
    spread: null,
  }
}
