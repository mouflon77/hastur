import type { Launch } from '#/data/types'
import { isDemoLaunch } from '#/modules/index/demoLaunch'

export type CoinMark = { first: boolean; topFdv: boolean }

/** Earliest real launch, and the real coin with the highest stored FDV. */
export function coinMarks(launches: Launch[]): Map<string, CoinMark> {
  const real = launches.filter((launch) => !isDemoLaunch(launch))
  const marks = new Map<string, CoinMark>()
  for (const launch of real) marks.set(launch.id, { first: false, topFdv: false })
  const first = [...real].sort((a, b) => {
    const byTime = a.launched_at.localeCompare(b.launched_at)
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id)
  })[0]
  if (first) marks.get(first.id)!.first = true
  const ranked = real
    .filter((launch) => launch.final_fdv_usd != null && launch.final_fdv_usd > 0)
    .sort((a, b) => b.final_fdv_usd! - a.final_fdv_usd! || a.id.localeCompare(b.id))
  if (ranked[0]) marks.get(ranked[0].id)!.topFdv = true
  return marks
}
