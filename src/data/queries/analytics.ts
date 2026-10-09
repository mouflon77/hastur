import { dbAll, dbFirst, dbRun, getDb } from '#/data/db'
import {
  memoryDustLaneRows,
  memoryRecordDustLane,
  memoryTokenAnalyticsRows,
} from '#/data/memory'
import {
  aggregateTokenAnalytics,
  laneFromBands,
  periodCutoff,
  type AnalyticsLinkRow,
  type AnalyticsLaunchRow,
  type AnalyticsPeriod,
  type DustLaneEvent,
  type TokenAnalytics,
} from '#/lib/tokenAnalytics'

/** Snapshot the story lane at the moment a token turns to dust. First write wins. */
export async function recordDustLane(
  launchId: string,
  launchedAt: string,
  dustedAt: string,
) {
  const db = await getDb()
  if (!db) {
    memoryRecordDustLane(launchId, launchedAt, dustedAt)
    return
  }
  const rows = await dbAll<{ sentiment_band: string | null }>(
    db,
    `SELECT n.sentiment_band AS sentiment_band
     FROM narrative_launches nl
     INNER JOIN narratives n ON n.id = nl.narrative_id
     WHERE nl.launch_id = ?`,
    [launchId],
  )
  const lane = laneFromBands(rows.map((row) => row.sentiment_band))
  try {
    await dbRun(
      db,
      `INSERT OR IGNORE INTO launch_dust_lanes
         (launch_id, dusted_at, launched_at, lane)
       VALUES (?, ?, ?, ?)`,
      [launchId, dustedAt, launchedAt, lane],
    )
  } catch (error) {
    console.error('[analytics] dust lane write failed', launchId, error)
  }
}

export async function tokenAnalytics(period: AnalyticsPeriod): Promise<TokenAnalytics> {
  const cutoff = periodCutoff(period)
  const db = await getDb()
  if (!db) {
    const rows = memoryTokenAnalyticsRows(cutoff)
    const dust = memoryDustLaneRows(cutoff)
    return aggregateTokenAnalytics(
      period,
      rows.launches,
      rows.links,
      dust.events,
      dust.since,
    )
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
  let dustTrackedSince: string | null = null
  let dustEvents: DustLaneEvent[] = []
  try {
    const mark = await dbFirst<{ marked_at: string }>(
      db,
      `SELECT marked_at FROM analytics_marks WHERE key = 'dust_lane'`,
    )
    dustTrackedSince = mark?.marked_at ?? null
    const since = dustTrackedSince
    dustEvents = await dbAll<DustLaneEvent>(
      db,
      `SELECT dusted_at, launched_at, lane
       FROM launch_dust_lanes
       WHERE (? IS NULL OR dusted_at >= ?)
         AND (? IS NULL OR dusted_at >= ?)`,
      [cutoff, cutoff, since, since],
    )
  } catch (error) {
    console.error('[analytics] dust lanes unavailable', error)
  }
  return aggregateTokenAnalytics(
    period,
    launches,
    links,
    dustEvents,
    dustTrackedSince,
  )
}
