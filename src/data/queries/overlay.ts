import { dbAll, dbFirst, getDb, inClause } from '#/data/db'
import {
  memoryEngagementTicksForSignals,
  memoryLaunchById,
  memorySignalsForNarrative,
  memoryTicksForLaunch,
} from '#/data/memory'
import { mapLaunch, mapSignal } from '#/data/rows'
import {
  buildNarrativeOverlay,
  type NarrativeOverlay,
} from '#/modules/index/overlay'
import type { Launch, Signal } from '#/data/types'

export async function getNarrativeOverlay(
  narrativeId: string,
  launchId?: string | null,
): Promise<NarrativeOverlay> {
  const db = await getDb()

  if (!db) {
    const signals = memorySignalsForNarrative(narrativeId)
    const launch = launchId ? memoryLaunchById(launchId) : null
    const ticks = launch ? memoryTicksForLaunch(launch.id) : []
    const engagementTicks = memoryEngagementTicksForSignals(
      signals.map((s) => s.id),
    ).map((t) => ({
      t: new Date(t.observed_at).getTime(),
      engagement: t.engagement,
      signalId: t.signal_id,
    }))
    return buildNarrativeOverlay({
      signals,
      launch,
      ticks: ticks.map((t) => ({
        price_usd: t.price_usd,
        observed_at: t.observed_at,
      })),
      engagementTicks,
    })
  }

  const nSignals = await dbAll<{ signal_id: string }>(
    db,
    `SELECT signal_id FROM narrative_signals WHERE narrative_id = ?`,
    [narrativeId],
  )
  const signalIds = nSignals.map((x) => x.signal_id)
  let signals: Signal[] = []
  if (signalIds.length) {
    signals = (
      await dbAll(
        db,
        `SELECT * FROM signals WHERE id IN ${inClause(signalIds).sql}`,
        signalIds,
      )
    ).map(mapSignal)
  }

  let launch: Launch | null = null
  if (launchId) {
    const row = await dbFirst(db, `SELECT * FROM launches WHERE id = ?`, [
      launchId,
    ])
    launch = row ? mapLaunch(row) : null
  } else {
    const link = await dbFirst<{ launch_id: string }>(
      db,
      `SELECT launch_id FROM narrative_launches WHERE narrative_id = ? LIMIT 1`,
      [narrativeId],
    )
    if (link?.launch_id) {
      const row = await dbFirst(db, `SELECT * FROM launches WHERE id = ?`, [
        link.launch_id,
      ])
      launch = row ? mapLaunch(row) : null
    }
  }

  let ticks: Array<{ price_usd: number; observed_at: string }> = []
  if (launch) {
    ticks = (
      await dbAll<{ price_usd: number; observed_at: string }>(
        db,
        `SELECT price_usd, observed_at FROM launch_ticks
         WHERE launch_id = ? ORDER BY observed_at ASC LIMIT 500`,
        [launch.id],
      )
    ).map((t) => ({
      price_usd: Number(t.price_usd),
      observed_at: String(t.observed_at),
    }))
  }

  let engagementTicks: Array<{ t: number; engagement: number }> = []
  if (signalIds.length) {
    const rows = await dbAll<{
      engagement: number
      observed_at: string
    }>(
      db,
      `SELECT engagement, observed_at FROM signal_engagement_ticks
       WHERE signal_id IN ${inClause(signalIds).sql}
       ORDER BY observed_at ASC LIMIT 1000`,
      signalIds,
    )
    engagementTicks = rows.map((t) => ({
      t: new Date(t.observed_at).getTime(),
      engagement: Number(t.engagement) || 0,
    }))
  }

  return buildNarrativeOverlay({
    signals,
    launch,
    ticks,
    engagementTicks,
  })
}
