import { dbAll, dbAllInChunks, dbFirst, dbRun, getDb, nowIso } from '#/data/db'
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
  Narrative,
  NarrativeCard,
  SignalSource,
} from '#/data/types'
import {
  isNarrativeActive,
  pulseActiveCutoffIso,
  type PulseView,
} from '#/lib/pulseShelf'

export type { PulseView }
export { isNarrativeActive, pulseActiveCutoffIso, PULSE_ACTIVE_MS } from '#/lib/pulseShelf'

function stripDemoLaunches(launches: Launch[]): Launch[] {
  return launches.filter((l) => !isDemoLaunch(l))
}

function isDemoSignalId(sourceId: string): boolean {
  return String(sourceId).startsWith('demo-')
}

export type PulseSourceFilter = 'all' | 'news' | 'x' | 'youtube'

export type PulseSourceCounts = {
  all: number
  news: number
  x: number
  youtube: number
}

export type PulseViewCounts = {
  latest: number
  highest: number
  archived: number
}

export type PulsePage = {
  narratives: NarrativeCard[]
  total: number
  page: number
  pageSize: number
  counts: PulseSourceCounts
  viewCounts: PulseViewCounts
  view: PulseView
}

const DEFAULT_PAGE_SIZE = 50

/** Product UI: no TikTok / sports aggregators (legacy rows stay in D1). */
function withoutRetiredSources(n: NarrativeCard): boolean {
  if (n.category === 'sports') return false
  if (n.sources.includes('tiktok')) return false
  if (n.sources.includes('sports') && n.sources.every((s) => s === 'sports')) {
    return false
  }
  return true
}

async function countPulseAll(): Promise<number> {
  const db = await getDb()
  if (!db) {
    return memoryListPulse().filter(withoutRetiredSources).length
  }
  const row = await dbFirst<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM narratives WHERE category != 'sports'`,
  )
  return Number(row?.c) || 0
}

/** One grouped query for tab badges — cheaper than 4 separate COUNTs. */
async function getPulseSourceCounts(): Promise<PulseSourceCounts> {
  const db = await getDb()
  if (!db) {
    const all = memoryListPulse().filter(withoutRetiredSources)
    return {
      all: all.length,
      news: all.filter((n) => n.sources.includes('news')).length,
      x: all.filter((n) => n.sources.includes('x')).length,
      youtube: all.filter((n) => n.sources.includes('youtube')).length,
    }
  }

  const [all, rows] = await Promise.all([
    countPulseAll(),
    dbAll<{ source: string; c: number }>(
      db,
      `SELECT s.source as source, COUNT(DISTINCT n.id) as c
       FROM narratives n
       JOIN narrative_signals ns ON ns.narrative_id = n.id
       JOIN signals s ON s.id = ns.signal_id
       WHERE n.category != 'sports'
         AND s.source IN ('news', 'x', 'youtube')
         AND s.source_id NOT LIKE 'demo-%'
       GROUP BY s.source`,
    ),
  ])

  const by = Object.fromEntries(
    rows.map((r) => [String(r.source), Number(r.c) || 0]),
  ) as Partial<Record<'news' | 'x' | 'youtube', number>>

  return {
    all,
    news: by.news ?? 0,
    x: by.x ?? 0,
    youtube: by.youtube ?? 0,
  }
}

async function getPulseViewCounts(
  source: PulseSourceFilter,
): Promise<PulseViewCounts> {
  const cutoff = pulseActiveCutoffIso()
  const db = await getDb()
  if (!db) {
    let all = memoryListPulse().filter(withoutRetiredSources)
    if (source !== 'all') {
      all = all.filter((n) => n.sources.includes(source))
    }
    const latest = all.filter((n) => isNarrativeActive(n.updated_at)).length
    return { latest, highest: latest, archived: all.length - latest }
  }

  const sourceJoin =
    source === 'all'
      ? ''
      : `AND n.id IN (
           SELECT ns.narrative_id
           FROM narrative_signals ns
           JOIN signals s ON s.id = ns.signal_id
           WHERE s.source = ?
             AND s.source_id NOT LIKE 'demo-%'
         )`
  const binds = source === 'all' ? [cutoff] : [source, cutoff]

  const active = await dbFirst<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM narratives n
     WHERE n.category != 'sports'
       ${sourceJoin}
       AND n.updated_at >= ?`,
    binds,
  )
  const archived = await dbFirst<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM narratives n
     WHERE n.category != 'sports'
       ${sourceJoin}
       AND n.updated_at < ?`,
    binds,
  )
  const latest = Number(active?.c) || 0
  return {
    latest,
    highest: latest,
    archived: Number(archived?.c) || 0,
  }
}

function orderSqlForView(view: PulseView): string {
  if (view === 'highest') {
    return 'ORDER BY n.attention DESC, n.lore_score DESC, n.updated_at DESC'
  }
  if (view === 'archived') {
    return 'ORDER BY n.updated_at DESC, n.attention DESC'
  }
  // latest — viral first
  return 'ORDER BY n.velocity DESC, n.attention DESC, n.updated_at DESC'
}

function sortMemoryForView(all: NarrativeCard[], view: PulseView): NarrativeCard[] {
  const copy = [...all]
  if (view === 'highest') {
    return copy.sort(
      (a, b) =>
        b.attention - a.attention ||
        (b.lore_score ?? 0) - (a.lore_score ?? 0) ||
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
    )
  }
  if (view === 'archived') {
    return copy.sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
        b.attention - a.attention,
    )
  }
  return copy.sort(
    (a, b) =>
      b.velocity - a.velocity ||
      b.attention - a.attention ||
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
  )
}

async function hydrateNarrativeCards(
  narratives: Narrative[],
): Promise<NarrativeCard[]> {
  if (!narratives.length) return []
  const db = await getDb()
  if (!db) return []

  const ids = narratives.map((n) => n.id)
  const nSignals = await dbAllInChunks<{
    narrative_id: string
    signal_id: string
  }>(
    db,
    (inSql) =>
      `SELECT narrative_id, signal_id FROM narrative_signals WHERE narrative_id IN ${inSql}`,
    ids,
  )
  const linkRows = await dbAllInChunks<{
    narrative_id: string
    launch_id: string
    pinned: number
  }>(
    db,
    (inSql) =>
      `SELECT narrative_id, launch_id, pinned FROM narrative_launches WHERE narrative_id IN ${inSql}`,
    ids,
  )

  const signalIds = [...new Set(nSignals.map((x) => x.signal_id))]
  const launchIds = [...new Set(linkRows.map((x) => x.launch_id))]

  const signals = (
    await dbAllInChunks<{ id: string; source: string; source_id: string }>(
      db,
      (inSql) =>
        `SELECT id, source, source_id FROM signals WHERE id IN ${inSql}`,
      signalIds,
    )
  ).map((r) => ({
    id: String(r.id),
    source: r.source as SignalSource,
    source_id: String(r.source_id),
  }))

  const launches = (
    await dbAllInChunks(
      db,
      (inSql) => `SELECT * FROM launches WHERE id IN ${inSql}`,
      launchIds,
    )
  ).map(mapLaunch)

  const signalById = new Map(signals.map((s) => [s.id, s]))
  const launchById = new Map(launches.map((l) => [l.id, l]))

  const signalsByNarrative = new Map<string, string[]>()
  for (const row of nSignals) {
    const list = signalsByNarrative.get(row.narrative_id)
    if (list) list.push(row.signal_id)
    else signalsByNarrative.set(row.narrative_id, [row.signal_id])
  }

  const linksByNarrative = new Map<
    string,
    Array<{ launch_id: string; pinned: boolean }>
  >()
  for (const row of linkRows) {
    const entry = { launch_id: row.launch_id, pinned: Boolean(row.pinned) }
    const list = linksByNarrative.get(row.narrative_id)
    if (list) list.push(entry)
    else linksByNarrative.set(row.narrative_id, [entry])
  }

  return narratives
    .map((n) => {
      const sIds = signalsByNarrative.get(n.id) ?? []
      const links = linksByNarrative.get(n.id) ?? []
      const linked = sIds
        .map((id) => signalById.get(id))
        .filter((s): s is NonNullable<typeof s> => s != null)
      const liveLinked = linked.filter((s) => !isDemoSignalId(s.source_id))
      const sources = [
        ...new Set(liveLinked.map((s) => s.source)),
      ] as SignalSource[]
      if (!sources.length && linked.length) {
        return null
      }
      return {
        ...n,
        launches: stripDemoLaunches(
          links
            .map((link) => {
              const l = launchById.get(link.launch_id)
              if (!l) return null
              return { ...l, pinned: link.pinned }
            })
            .filter((l): l is NonNullable<typeof l> => l != null),
        ),
        sources,
        source_meta: sources.map((source) => ({ source, live: true })),
      }
    })
    .filter((n): n is NarrativeCard => n != null)
    .filter(withoutRetiredSources)
}

/**
 * Paginated Pulse board (50/page).
 * latest = updated <24h, viral-first · highest = same window, attention-first
 * (no live price/impressions API) · archived = older than 24h (tracking only).
 */
export async function getPulsePage(opts?: {
  page?: number
  pageSize?: number
  source?: PulseSourceFilter
  view?: PulseView
  /** Tab badge counts — skip for match-lab / internal callers. */
  includeCounts?: boolean
}): Promise<PulsePage> {
  const page = Math.max(1, Math.floor(opts?.page ?? 1))
  const pageSize = Math.min(
    100,
    Math.max(1, Math.floor(opts?.pageSize ?? DEFAULT_PAGE_SIZE)),
  )
  const source = opts?.source ?? 'all'
  const view = opts?.view ?? 'latest'
  const offset = (page - 1) * pageSize
  const includeCounts = opts?.includeCounts !== false
  const cutoff = pulseActiveCutoffIso()

  const emptyCounts: PulseSourceCounts = {
    all: 0,
    news: 0,
    x: 0,
    youtube: 0,
  }
  const emptyViews: PulseViewCounts = { latest: 0, highest: 0, archived: 0 }

  const db = await getDb()
  if (!db) {
    let all = memoryListPulse().filter(withoutRetiredSources)
    if (source !== 'all') {
      all = all.filter((n) => n.sources.includes(source))
    }
    const active = all.filter((n) => isNarrativeActive(n.updated_at))
    const archived = all.filter((n) => !isNarrativeActive(n.updated_at))
    const pool = view === 'archived' ? archived : active
    const sorted = sortMemoryForView(pool, view)
    const counts = includeCounts
      ? await getPulseSourceCounts()
      : emptyCounts
    const viewCounts = includeCounts
      ? {
          latest: active.length,
          highest: active.length,
          archived: archived.length,
        }
      : emptyViews
    return {
      narratives: sorted.slice(offset, offset + pageSize),
      total: sorted.length,
      page,
      pageSize,
      counts,
      viewCounts,
      view,
    }
  }

  const [counts, viewCounts] = await Promise.all([
    includeCounts ? getPulseSourceCounts() : Promise.resolve(emptyCounts),
    includeCounts
      ? getPulseViewCounts(source)
      : Promise.resolve(emptyViews),
  ])

  const total =
    view === 'archived'
      ? viewCounts.archived
      : view === 'highest'
        ? viewCounts.highest
        : viewCounts.latest

  const sourceClause =
    source === 'all'
      ? ''
      : `AND n.id IN (
           SELECT ns.narrative_id
           FROM narrative_signals ns
           JOIN signals s ON s.id = ns.signal_id
           WHERE s.source = ?
             AND s.source_id NOT LIKE 'demo-%'
         )`
  const ageClause =
    view === 'archived' ? 'AND n.updated_at < ?' : 'AND n.updated_at >= ?'
  const binds: unknown[] =
    source === 'all' ? [cutoff, pageSize, offset] : [source, cutoff, pageSize, offset]

  const rows = (
    await dbAll(
      db,
      `SELECT n.*
       FROM narratives n
       WHERE n.category != 'sports'
         ${sourceClause}
         ${ageClause}
       ${orderSqlForView(view)}
       LIMIT ? OFFSET ?`,
      binds,
    )
  ).map(mapNarrative)

  const narratives = await hydrateNarrativeCards(rows)
  return {
    narratives,
    total,
    page,
    pageSize,
    counts,
    viewCounts,
    view,
  }
}

/** First page helper for match lab / legacy callers. */
export async function getPulseBoard(limit = 80): Promise<NarrativeCard[]> {
  const page = await getPulsePage({
    page: 1,
    pageSize: Math.min(100, limit),
    source: 'all',
    view: 'latest',
    includeCounts: false,
  })
  return page.narratives
}

export async function getNarrativeCard(
  narrativeId: string,
): Promise<NarrativeCard | null> {
  const db = await getDb()
  if (!db) {
    return memoryListPulse().find((n) => n.id === narrativeId) ?? null
  }
  const row = await dbFirst(db, `SELECT * FROM narratives WHERE id = ?`, [
    narrativeId,
  ])
  if (!row) return null
  const cards = await hydrateNarrativeCards([mapNarrative(row)])
  return cards[0] ?? null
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
        `SELECT * FROM launches ORDER BY launched_at DESC LIMIT 200`,
      )
    ).map(mapLaunch),
  )
  if (!launches.length) return []

  const ids = launches.map((l) => l.id)
  const links = await dbAllInChunks<{ narrative_id: string; launch_id: string }>(
    db,
    (inSql) =>
      `SELECT narrative_id, launch_id FROM narrative_launches WHERE launch_id IN ${inSql}`,
    ids,
  )
  const narrativeIds = [...new Set(links.map((x) => x.narrative_id))]
  const narratives = await dbAllInChunks<{
    id: string
    title: string
    attention: number
  }>(
    db,
    (inSql) =>
      `SELECT id, title, attention FROM narratives WHERE id IN ${inSql}`,
    narrativeIds,
  )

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
      `SELECT * FROM signals
       WHERE source NOT IN ('tiktok', 'sports')
         AND source_id NOT LIKE 'demo-%'
       ORDER BY occurred_at DESC LIMIT 80`,
    )
  ).map(mapSignal)

  if (!signals.length) return []
  const signalIds = signals.map((s) => s.id)
  const nSignals = await dbAllInChunks<{
    narrative_id: string
    signal_id: string
  }>(
    db,
    (inSql) =>
      `SELECT narrative_id, signal_id FROM narrative_signals WHERE signal_id IN ${inSql}`,
    signalIds,
  )
  const narrativeIds = [...new Set(nSignals.map((x) => x.narrative_id))]
  const narratives = await dbAllInChunks<{ id: string; title: string }>(
    db,
    (inSql) => `SELECT id, title FROM narratives WHERE id IN ${inSql}`,
    narrativeIds,
  )
  const nLaunches = await dbAllInChunks<{
    narrative_id: string
    launch_id: string
  }>(
    db,
    (inSql) =>
      `SELECT narrative_id, launch_id FROM narrative_launches WHERE narrative_id IN ${inSql}`,
    narrativeIds,
  )
  const launchIds = [...new Set(nLaunches.map((x) => x.launch_id))]
  const launches = (
    await dbAllInChunks(
      db,
      (inSql) => `SELECT * FROM launches WHERE id IN ${inSql}`,
      launchIds,
    )
  ).map(mapLaunch)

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
