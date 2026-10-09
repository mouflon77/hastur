import { dbAll, getDb } from '#/data/db'
import { memoryTokenAnalyticsRows } from '#/data/memory'
import {
  aggregateTokenAnalytics,
  periodCutoff,
  type AnalyticsLinkRow,
  type AnalyticsLaunchRow,
  type AnalyticsPeriod,
  type TokenAnalytics,
} from '#/lib/tokenAnalytics'

export async function tokenAnalytics(period: AnalyticsPeriod): Promise<TokenAnalytics> {
  const cutoff = periodCutoff(period)
  const db = await getDb()
  if (!db) {
    const rows = memoryTokenAnalyticsRows(cutoff)
    return aggregateTokenAnalytics(period, rows.launches, rows.links)
  }

  const launches = await dbAll<AnalyticsLaunchRow>(
    db,
    `SELECT id, lifecycle_stage, launched_at, dust_at
     FROM launches
     WHERE (? IS NULL OR launched_at >= ?)`,
    [cutoff, cutoff],
  )
  const links = await dbAll<AnalyticsLinkRow>(
    db,
    `SELECT nl.launch_id AS launch_id,
            n.sentiment_band AS sentiment_band,
            s.source AS source,
            s.source_id AS source_id,
            s.url AS url
     FROM narrative_launches nl
     INNER JOIN narratives n ON n.id = nl.narrative_id
     LEFT JOIN narrative_signals ns ON ns.narrative_id = n.id
     LEFT JOIN signals s ON s.id = ns.signal_id
     WHERE nl.launch_id IN (
       SELECT id FROM launches WHERE (? IS NULL OR launched_at >= ?)
     )`,
    [cutoff, cutoff],
  )
  return aggregateTokenAnalytics(period, launches, links)
}
