import { dbAll, dbFirst, dbRun, getDb, inClause, nowIso } from '#/data/db'
import {
  memoryGetSettings,
  memoryListFeed,
  memoryListLaunches,
  memoryListPulse,
  memoryUpdateSettings,
} from '#/data/memory'
import { mapLaunch, mapNarrative, mapSettings, mapSignal } from '#/data/rows'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import type {
  CoinRow,
  FeedItem,
  Launch,
  LifecycleSettings,
  NarrativeCard,
} from '#/data/types'

function stripDemoLaunches(launches: Launch[]): Launch[] {
  const live = launches.filter((l) => !isDemoLaunch(l))
  if (process.env.ALCHEMY_API_KEY) return live
  return live.length ? live : launches
}

export async function getPulseBoard(): Promise<NarrativeCard[]> {
  const db = await getDb()
  if (!db) {
    return memoryListPulse()
      .map((n) => ({
        ...n,
        launches: stripDemoLaunches(n.launches),
      }))
      .filter(withoutTikTokSource)
  }

  const narratives = (
    await dbAll(
      db,
      `SELECT * FROM narratives
       ORDER BY lore_score DESC, attention DESC
       LIMIT 40`,
    )
  ).map(mapNarrative)

  if (!narratives.length) return []
  const ids = narratives.map((n) => n.id)
  const { sql: inSql, binds } = inClause(ids)

  const nSignals = await dbAll<{ narrative_id: string; signal_id: string }>(
    db,
    `SELECT narrative_id, signal_id FROM narrative_signals WHERE narrative_id IN ${inSql}`,
    binds,
  )
  const linkRows = await dbAll<{
    narrative_id: string
    launch_id: string
    pinned: number
  }>(
    db,
    `SELECT narrative_id, launch_id, pinned FROM narrative_launches WHERE narrative_id IN ${inSql}`,
    binds,
  )

  const signalIds = [...new Set(nSignals.map((x) => x.signal_id))]
  const launchIds = [...new Set(linkRows.map((x) => x.launch_id))]

  const signals = signalIds.length
    ? (
        await dbAll(
          db,
          `SELECT id, source, source_id FROM signals WHERE id IN ${inClause(signalIds).sql}`,
          signalIds,
        )
      ).map((r) => ({
        id: String(r.id),
        source: r.source as NarrativeCard['sources'][number],
        source_id: String(r.source_id),
      }))
    : []

  const launches = launchIds.length
    ? (await dbAll(db, `SELECT * FROM launches WHERE id IN ${inClause(launchIds).sql}`, launchIds)).map(
        mapLaunch,
      )
    : []

  return narratives
    .map((n) => {
      const sIds = nSignals
        .filter((x) => x.narrative_id === n.id)
        .map((x) => x.signal_id)
      const links = linkRows.filter((x) => x.narrative_id === n.id)
      const pinnedById = new Map(
        links.map((x) => [x.launch_id, Boolean(x.pinned)]),
      )
      const lIds = links.map((x) => x.launch_id)
      const linked = signals.filter((s) => sIds.includes(s.id))
      const sources = [...new Set(linked.map((s) => s.source))] as NarrativeCard['sources']
      const source_meta = sources.map((source) => ({
        source,
        live: linked
          .filter((s) => s.source === source)
          .some((s) => !String(s.source_id).startsWith('demo-')),
      }))
      return {
        ...n,
        launches: stripDemoLaunches(
          launches
            .filter((l) => lIds.includes(l.id))
            .map((l) => ({ ...l, pinned: pinnedById.get(l.id) ?? false })),
        ),
        sources,
        source_meta,
      }
    })
    .filter(withoutTikTokSource)
}

/** Product UI no longer surfaces TikTok lore (legacy rows stay in D1). */
function withoutTikTokSource(n: NarrativeCard): boolean {
  return !n.sources.includes('tiktok')
}

export async function getCoinsBoard(): Promise<CoinRow[]> {
  const db = await getDb()
  if (!db) {
    const launches = stripDemoLaunches(memoryListLaunches())
    const narratives = memoryListPulse()
    return launches
      .sort(
        (a, b) =>
          new Date(b.launched_at).getTime() - new Date(a.launched_at).getTime(),
      )
      .map((l) => ({
        ...l,
        narratives: narratives
          .filter((n) => n.launches.some((x) => x.id === l.id))
          .map((n) => ({ id: n.id, title: n.title, score: n.attention })),
      }))
  }

  const launches = stripDemoLaunches(
    (
      await dbAll(
        db,
        `SELECT * FROM launches ORDER BY launched_at DESC LIMIT 80`,
      )
    ).map(mapLaunch),
  )
  if (!launches.length) return []

  const ids = launches.map((l) => l.id)
  const links = await dbAll<{ narrative_id: string; launch_id: string }>(
    db,
    `SELECT narrative_id, launch_id FROM narrative_launches WHERE launch_id IN ${inClause(ids).sql}`,
    ids,
  )
  const narrativeIds = [...new Set(links.map((x) => x.narrative_id))]
  const narratives = narrativeIds.length
    ? await dbAll<{ id: string; title: string; attention: number }>(
        db,
        `SELECT id, title, attention FROM narratives WHERE id IN ${inClause(narrativeIds).sql}`,
        narrativeIds,
      )
    : []

  return launches.map((l) => {
    const nIds = links.filter((x) => x.launch_id === l.id).map((x) => x.narrative_id)
    return {
      ...l,
      narratives: narratives
        .filter((n) => nIds.includes(n.id))
        .map((n) => ({
          id: n.id,
          title: n.title,
          score: Number(n.attention) || 0,
        })),
    }
  })
}

export async function getFeedTape(): Promise<FeedItem[]> {
  const db = await getDb()
  if (!db) return memoryListFeed()

  const signals = (
    await dbAll(
      db,
      `SELECT * FROM signals WHERE source != 'tiktok' ORDER BY occurred_at DESC LIMIT 80`,
    )
  ).map(mapSignal)

  if (!signals.length) return []
  const signalIds = signals.map((s) => s.id)
  const nSignals = await dbAll<{ narrative_id: string; signal_id: string }>(
    db,
    `SELECT narrative_id, signal_id FROM narrative_signals WHERE signal_id IN ${inClause(signalIds).sql}`,
    signalIds,
  )
  const narrativeIds = [...new Set(nSignals.map((x) => x.narrative_id))]
  const narratives = narrativeIds.length
    ? await dbAll<{ id: string; title: string }>(
        db,
        `SELECT id, title FROM narratives WHERE id IN ${inClause(narrativeIds).sql}`,
        narrativeIds,
      )
    : []
  const nLaunches = narrativeIds.length
    ? await dbAll<{ narrative_id: string; launch_id: string }>(
        db,
        `SELECT narrative_id, launch_id FROM narrative_launches WHERE narrative_id IN ${inClause(narrativeIds).sql}`,
        narrativeIds,
      )
    : []
  const launchIds = [...new Set(nLaunches.map((x) => x.launch_id))]
  const launches = launchIds.length
    ? (await dbAll(db, `SELECT * FROM launches WHERE id IN ${inClause(launchIds).sql}`, launchIds)).map(
        mapLaunch,
      )
    : []

  return signals.map((s) => {
    const narrativeId = nSignals.find((x) => x.signal_id === s.id)?.narrative_id
    const narrative = narratives.find((n) => n.id === narrativeId)
    const lIds = narrative
      ? nLaunches.filter((x) => x.narrative_id === narrative.id).map((x) => x.launch_id)
      : []
    return {
      ...s,
      launches: stripDemoLaunches(launches.filter((l) => lIds.includes(l.id))),
      narrative_title: narrative?.title ?? null,
    }
  })
}

export async function getSettings(): Promise<LifecycleSettings> {
  const db = await getDb()
  if (!db) return memoryGetSettings()
  const row = await dbFirst(db, `SELECT * FROM lifecycle_settings WHERE id = 1`)
  return row ? mapSettings(row) : memoryGetSettings()
}

export async function updateSettings(
  patch: Partial<Omit<LifecycleSettings, 'id' | 'updated_at'>>,
): Promise<LifecycleSettings> {
  const db = await getDb()
  if (!db) return memoryUpdateSettings(patch)

  const current = await getSettings()
  const next = {
    ath_multiple: patch.ath_multiple ?? current.ath_multiple,
    dust_drawdown_pct: patch.dust_drawdown_pct ?? current.dust_drawdown_pct,
    dust_idle_hours: patch.dust_idle_hours ?? current.dust_idle_hours,
    dust_max_mcap_usd: patch.dust_max_mcap_usd ?? current.dust_max_mcap_usd,
    tick_interval_minutes:
      patch.tick_interval_minutes ?? current.tick_interval_minutes,
    updated_at: nowIso(),
  }
  await dbRun(
    db,
    `UPDATE lifecycle_settings SET
      ath_multiple = ?, dust_drawdown_pct = ?, dust_idle_hours = ?,
      dust_max_mcap_usd = ?, tick_interval_minutes = ?, updated_at = ?
     WHERE id = 1`,
    [
      next.ath_multiple,
      next.dust_drawdown_pct,
      next.dust_idle_hours,
      next.dust_max_mcap_usd,
      next.tick_interval_minutes,
      next.updated_at,
    ],
  )
  return { id: 1, ...next }
}

export async function listLaunches(): Promise<Launch[]> {
  const db = await getDb()
  if (!db) return stripDemoLaunches(memoryListLaunches())
  const rows = await dbAll(db, `SELECT * FROM launches ORDER BY launched_at DESC`)
  return stripDemoLaunches(rows.map(mapLaunch))
}
