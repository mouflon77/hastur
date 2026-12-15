import { isRedditSignal } from '#/lib/reddit'

export const ANALYTICS_PERIODS = ['24h', '7d', '30d', '90d', 'all'] as const
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number]

export type StoryLane = 'early' | 'forming' | 'outbreak'
export type OutbreakSource = 'x' | 'youtube' | 'reddit' | 'news'

export type LaneCoinSplit = {
  coin: number
  none: number
}

export type TokenAnalytics = {
  period: AnalyticsPeriod
  tracked: number
  dust: number
  live: number
  outbreak: number
  outbreakBySource: Record<OutbreakSource, number>
  dustMedianHours: Record<StoryLane, number | null>
  dustByLane: Record<StoryLane, number>
  /** When lane-at-dust recording started. Null until that table exists. */
  dustTrackedSince: string | null
  /** Stories in each column, split by whether a coin is connected. */
  storiesByLane: Record<StoryLane, LaneCoinSplit>
  /** Peaks recorded in this window (ath_fdv_at). Forward-only. */
  athSample: number
  /** Mean hours from launch to ATH FDV for peaks in this window. */
  athMeanHours: number | null
  /** Mean ATH FDV (USD) for peaks in this window. */
  athMeanFdvUsd: number | null
}

export type DustLaneEvent = {
  dusted_at: string
  launched_at: string
  lane: string
}

export type AnalyticsLaunchRow = {
  id: string
  lifecycle_stage: string
  launched_at: string
  dust_at: string | null
  ath_fdv_usd?: number | null
  ath_fdv_at?: string | null
}

export type AthFdvPeak = {
  launched_at: string
  ath_fdv_at: string
  ath_fdv_usd: number
}

export type AnalyticsLinkRow = {
  launch_id: string
  sentiment_band: string | null
  source: string | null
  source_id: string | null
  url: string | null
}

const PERIOD_HOURS: Record<Exclude<AnalyticsPeriod, 'all'>, number> = {
  '24h': 24,
  '7d': 24 * 7,
  '30d': 24 * 30,
  '90d': 24 * 90,
}

export function periodCutoff(period: AnalyticsPeriod, now = Date.now()): string | null {
  if (period === 'all') return null
  return new Date(now - PERIOD_HOURS[period] * 3_600_000).toISOString()
}

/** Reddit arrives as a news signal whose id or url points at reddit. */
export function outbreakSource(
  source: string | null,
  sourceId: string | null,
  url: string | null,
): OutbreakSource | null {
  if (source === 'x') return 'x'
  if (source === 'youtube') return 'youtube'
  if (source !== 'news') return null
  if (isRedditSignal({ source, source_id: sourceId, url })) return 'reddit'
  return 'news'
}

export function laneFromBands(bands: Iterable<string | null | undefined>): StoryLane {
  const set = new Set(bands)
  if (set.has('outbreak')) return 'outbreak'
  if (set.has('endemic')) return 'forming'
  return 'early'
}

export function storyLane(band: string | null | undefined): StoryLane {
  if (band === 'outbreak') return 'outbreak'
  if (band === 'endemic') return 'forming'
  return 'early'
}

export function emptyStorySplit(): Record<StoryLane, LaneCoinSplit> {
  return {
    early: { coin: 0, none: 0 },
    forming: { coin: 0, none: 0 },
    outbreak: { coin: 0, none: 0 },
  }
}

function medianHours(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const value =
    sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
  return Math.round(value * 10) / 10
}

function mean(values: number[]): number | null {
  if (!values.length) return null
  const sum = values.reduce((acc, n) => acc + n, 0)
  return Math.round((sum / values.length) * 10) / 10
}

export function aggregateAthFdvPeaks(peaks: AthFdvPeak[]): {
  athSample: number
  athMeanHours: number | null
  athMeanFdvUsd: number | null
} {
  const hours: number[] = []
  const values: number[] = []
  for (const peak of peaks) {
    const start = Date.parse(peak.launched_at)
    const end = Date.parse(peak.ath_fdv_at)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue
    if (!(peak.ath_fdv_usd > 0)) continue
    hours.push((end - start) / 3_600_000)
    values.push(peak.ath_fdv_usd)
  }
  return {
    athSample: values.length,
    athMeanHours: mean(hours),
    athMeanFdvUsd: values.length
      ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
      : null,
  }
}

export function aggregateTokenAnalytics(
  period: AnalyticsPeriod,
  launches: AnalyticsLaunchRow[],
  links: AnalyticsLinkRow[],
  dustEvents: DustLaneEvent[] = [],
  dustTrackedSince: string | null = null,
  athPeaks: AthFdvPeak[] = [],
): TokenAnalytics {
  const bands = new Map<string, Set<string>>()
  const sources = new Map<string, Set<OutbreakSource>>()

  for (const link of links) {
    if (link.sentiment_band) {
      const set = bands.get(link.launch_id) ?? new Set<string>()
      set.add(link.sentiment_band)
      bands.set(link.launch_id, set)
    }
    if (link.sentiment_band !== 'outbreak') continue
    const kind = outbreakSource(link.source, link.source_id, link.url)
    if (!kind) continue
    const set = sources.get(link.launch_id) ?? new Set<OutbreakSource>()
    set.add(kind)
    sources.set(link.launch_id, set)
  }

  const outbreakBySource: Record<OutbreakSource, number> = {
    x: 0,
    youtube: 0,
    reddit: 0,
    news: 0,
  }
  const durations: Record<StoryLane, number[]> = {
    early: [],
    forming: [],
    outbreak: [],
  }
  const dustByLane: Record<StoryLane, number> = {
    early: 0,
    forming: 0,
    outbreak: 0,
  }
  let dust = 0
  let outbreak = 0

  for (const launch of launches) {
    const launchBands = bands.get(launch.id) ?? new Set<string>()
    if (launchBands.has('outbreak')) {
      outbreak += 1
      for (const kind of sources.get(launch.id) ?? []) outbreakBySource[kind] += 1
    }
    if (launch.lifecycle_stage !== 'dust') continue
    dust += 1
  }

  for (const event of dustEvents) {
    const lane =
      event.lane === 'early' || event.lane === 'forming' || event.lane === 'outbreak'
        ? event.lane
        : null
    if (!lane) continue
    const start = Date.parse(event.launched_at)
    const end = Date.parse(event.dusted_at)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue
    dustByLane[lane] += 1
    durations[lane].push((end - start) / 3_600_000)
  }

  const ath = aggregateAthFdvPeaks(athPeaks)
  return {
    period,
    tracked: launches.length,
    dust,
    live: launches.length - dust,
    outbreak,
    outbreakBySource,
    dustMedianHours: {
      early: medianHours(durations.early),
      forming: medianHours(durations.forming),
      outbreak: medianHours(durations.outbreak),
    },
    dustByLane,
    dustTrackedSince,
    storiesByLane: emptyStorySplit(),
    athSample: ath.athSample,
    athMeanHours: ath.athMeanHours,
    athMeanFdvUsd: ath.athMeanFdvUsd,
  }
}
