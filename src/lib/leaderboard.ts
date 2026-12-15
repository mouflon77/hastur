import type { Launch, NarrativeCard } from '#/data/types'
import { isDemoLaunch } from '#/modules/index/demoLaunch'

export type LeaderboardMetric = 'ath' | 'r0'
export type LeaderboardWindow = '6h' | '12h' | '1d' | '1w' | '1m'

export type LeaderboardResponse = {
  metric: LeaderboardMetric
  window: LeaderboardWindow
  updatedAt: string
  narratives: NarrativeCard[]
}

const WINDOW_MS: Record<LeaderboardWindow, number> = {
  '6h': 6 * 3600_000,
  '12h': 12 * 3600_000,
  '1d': 24 * 3600_000,
  '1w': 7 * 24 * 3600_000,
  '1m': 30 * 24 * 3600_000,
}

export function leaderboardCutoffIso(
  window: LeaderboardWindow,
  now = Date.now(),
): string {
  return new Date(now - WINDOW_MS[window]).toISOString()
}

export function cardAthFdv(card: NarrativeCard): number {
  let best = 0
  for (const launch of card.launches) {
    if (isDemoLaunch(launch)) continue
    const val = launch.ath_fdv_usd ?? launch.final_fdv_usd ?? 0
    if (Number.isFinite(val) && val > best) best = val
  }
  return best
}

export function cardBestAthLaunch(card: NarrativeCard): Launch | null {
  const real = card.launches.filter((l) => !isDemoLaunch(l))
  if (!real.length) return null
  return (
    [...real].sort(
      (a, b) =>
        (b.ath_fdv_usd ?? b.final_fdv_usd ?? 0) -
        (a.ath_fdv_usd ?? a.final_fdv_usd ?? 0),
    )[0] ?? null
  )
}

export function cardPeakR0(card: NarrativeCard): number {
  const peak = card.r0_peak ?? card.r0 ?? 0
  const current = card.r0 ?? 0
  return Math.max(
    Number.isFinite(peak) ? peak : 0,
    Number.isFinite(current) ? current : 0,
  )
}
