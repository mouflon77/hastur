import { dbAll, dbAllInChunks, dbFirst, dbRun, getDb, nowIso } from '#/data/db'
import { ensureHandleAndShareSchema } from '#/data/ensureSchema'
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
  NarrativeTrend,
  SignalSource,
} from '#/data/types'
import { coverFromSignals } from '#/lib/postCover'
import { newShareCode } from '#/lib/shareCode'
import { displayBadges } from '#/lib/reddit'
import { fillMissingSentiment } from '#/modules/index/sentimentPass'
import {
  buildMentionSeries,
  impressionDirection,
} from '#/modules/index/overlay'
import {
  hasLeftEarly,
  isNarrativeActive,
  isNarrativeArchived,
  isNarrativeLaunchedRecently,
  pulseActiveCutoffIso,
  type PulseView,
} from '#/lib/pulseShelf'

export type { PulseView }
export {
  isNarrativeActive,
  isNarrativeLaunchedRecently,
  pulseActiveCutoffIso,
  PULSE_ACTIVE_MS,
} from '#/lib/pulseShelf'

function stripDemoLaunches(launches: Launch[]): Launch[] {
  return launches.filter((l) => !isDemoLaunch(l))
}

function isDemoSignalId(sourceId: string): boolean {
  return String(sourceId).startsWith('demo-')
}

export type PulseSourceFilter = 'all' | 'news' | 'reddit' | 'x' | 'youtube'

export type PulseSourceCounts = {
  all: number
  news: number
  reddit: number
  x: number
  youtube: number
}

/** Reddit rows stay source = news. Match the id or the url. */
const REDDIT_SQL = `(
  lower(s.source_id) LIKE 'reddit-%'
  OR lower(s.source_id) LIKE '%reddit.com%'
  OR lower(ifnull(s.url, '')) LIKE '%reddit.com%'
)`

function cardMatchesSource(card: NarrativeCard, source: PulseSourceFilter): boolean {
  if (source === 'all') return true
  return card.source_meta.some((meta) => meta.source === source)
}

function sourceMembershipSql(source: PulseSourceFilter): string {
  if (source === 'all') return ''
  if (source === 'reddit') {
    return `AND n.id IN (
           SELECT ns.narrative_id
           FROM narrative_signals ns
           JOIN signals s ON s.id = ns.signal_id
           WHERE s.source = 'news'
             AND s.source_id NOT LIKE 'demo-%'
             AND ${REDDIT_SQL}
         )`
  }
  if (source === 'news') {
    return `AND n.id IN (
           SELECT ns.narrative_id
           FROM narrative_signals ns
           JOIN signals s ON s.id = ns.signal_id
           WHERE s.source = 'news'
             AND s.source_id NOT LIKE 'demo-%'
             AND NOT ${REDDIT_SQL}
         )`
  }
  return `AND n.id IN (
           SELECT ns.narrative_id
           FROM narrative_signals ns
           JOIN signals s ON s.id = ns.signal_id
           WHERE s.source = ?
             AND s.source_id NOT LIKE 'demo-%'
         )`
}

export type PulseViewCounts = {
  latest: number
  updated: number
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

/** Source pills follow the shelf you're on, so the number matches the list. */
async function getPulseSourceCounts(
  view: PulseView = 'latest',
): Promise<PulseSourceCounts> {
  const db = await getDb()
  if (!db) {
    const all = memoryShelf(memoryListPulse().filter(withoutRetiredSources), view)
    return {
      all: all.length,
      news: all.filter((n) => cardMatchesSource(n, 'news')).length,
      reddit: all.filter((n) => cardMatchesSource(n, 'reddit')).length,
      x: all.filter((n) => cardMatchesSource(n, 'x')).length,
      youtube: all.filter((n) => cardMatchesSource(n, 'youtube')).length,
    }
  }

  const cutoff = pulseActiveCutoffIso()
  const age = ageClauseForView(view)
  const cutoffs = ageBindsForView(view, cutoff)
  const [allRow, rows] = await Promise.all([
    dbFirst<{ c: number }>(
      db,
      `SELECT COUNT(*) as c FROM narratives n
       WHERE n.category != 'sports'
         ${age}`,
      cutoffs,
    ),
    dbAll<{ source: string; c: number }>(
      db,
      `SELECT
         CASE
           WHEN s.source = 'news' AND ${REDDIT_SQL} THEN 'reddit'
           ELSE s.source
         END as source,
         COUNT(DISTINCT n.id) as c
       FROM narratives n
       JOIN narrative_signals ns ON ns.narrative_id = n.id
       JOIN signals s ON s.id = ns.signal_id
       WHERE n.category != 'sports'
         AND s.source IN ('news', 'x', 'youtube')
         AND s.source_id NOT LIKE 'demo-%'
         ${age}
       GROUP BY 1`,
      cutoffs,
    ),
  ])
  const all = Number(allRow?.c) || 0

  const by = Object.fromEntries(
    rows.map((r) => [String(r.source), Number(r.c) || 0]),
  ) as Partial<Record<'news' | 'reddit' | 'x' | 'youtube', number>>

  return {
    all,
    news: by.news ?? 0,
    reddit: by.reddit ?? 0,
    x: by.x ?? 0,
    youtube: by.youtube ?? 0,
  }
}

/** Write Signal, Fringe, Velocity, and R0 onto stories the page is about to show. */
async function scoreUnscored(rows: Narrative[]): Promise<void> {
  const missing = rows.filter((n) => n.r0 == null).map((n) => n.id)
  if (!missing.length) return
  const filled = await fillMissingSentiment(missing)
  const byId = new Map(filled.map((row) => [row.id, row]))
  for (const row of rows) {
    const next = byId.get(row.id)
    if (!next) continue
    row.s_conv = next.s_conv
    row.s_fringe = next.s_fringe
    row.v_abn = next.v_abn
    row.r0 = next.r0
    row.bridge = next.bridge
    row.sentiment_band =
      next.sentiment_band === 'controlled' ||
      next.sentiment_band === 'endemic' ||
      next.sentiment_band === 'outbreak'
        ? next.sentiment_band
        : null
    if (
      next.stage === 'early' ||
      next.stage === 'forming' ||
      next.stage === 'accelerating'
    ) {
      row.stage = next.stage
    }
  }
}

function launchedAt(n: { created_at?: string; updated_at: string }): string {
  return n.created_at || n.updated_at
}

async function getPulseViewCounts(
  source: PulseSourceFilter,
): Promise<PulseViewCounts> {
  const cutoff = pulseActiveCutoffIso()
  const db = await getDb()
  if (!db) {
    let all = memoryListPulse().filter(withoutRetiredSources)
    if (source !== 'all') {
      all = all.filter((n) => cardMatchesSource(n, source))
    }
    const firstSeen = all.filter((n) =>
      isNarrativeLaunchedRecently(launchedAt(n)),
    ).length
    const refreshed = all.filter((n) => isNarrativeRefreshed(n)).length
    const archived = all.filter((n) => isNarrativeArchived(n)).length
    return { latest: firstSeen, updated: refreshed, highest: firstSeen, archived }
  }

  const sourceJoin = sourceMembershipSql(source)
  const sourceBinds = source === 'x' || source === 'youtube' ? [source] : []

  const row = await dbFirst<{
    latest: number
    updated: number
    first_seen: number
    archived: number
  }>(
    db,
    `SELECT
       SUM(CASE WHEN COALESCE(n.created_at, n.updated_at) >= ? THEN 1 ELSE 0 END) as latest,
       SUM(CASE WHEN n.updated_at >= ? AND COALESCE(n.created_at, n.updated_at) < ? AND ${LEFT_EARLY_SQL} THEN 1 ELSE 0 END) as updated,
       SUM(CASE WHEN COALESCE(n.created_at, n.updated_at) >= ? THEN 1 ELSE 0 END) as first_seen,
       SUM(CASE
         WHEN COALESCE(n.created_at, n.updated_at) < ?
          AND (n.updated_at < ? OR NOT ${LEFT_EARLY_SQL}) THEN 1 ELSE 0 END) as archived
     FROM narratives n
     WHERE n.category != 'sports'
       ${sourceJoin}`,
    [cutoff, cutoff, cutoff, cutoff, cutoff, cutoff, ...sourceBinds],
  )
  return {
    latest: Number(row?.latest) || 0,
    updated: Number(row?.updated) || 0,
    highest: Number(row?.first_seen) || 0,
    archived: Number(row?.archived) || 0,
  }
}

function orderSqlForView(view: PulseView): string {
  if (view === 'highest') {
    return 'ORDER BY n.r0 DESC, n.v_abn DESC, COALESCE(n.created_at, n.updated_at) DESC'
  }
  if (view === 'latest') {
    return 'ORDER BY COALESCE(n.created_at, n.updated_at) DESC, n.r0 DESC, n.v_abn DESC'
  }
  if (view === 'updated') {
    return 'ORDER BY n.updated_at DESC, n.r0 DESC, n.v_abn DESC'
  }
  if (view === 'archived') {
    return 'ORDER BY n.updated_at DESC, n.r0 DESC'
  }
  return 'ORDER BY COALESCE(n.created_at, n.updated_at) DESC, n.r0 DESC, n.v_abn DESC'
}

function sortMemoryForView(all: NarrativeCard[], view: PulseView): NarrativeCard[] {
  const copy = [...all]
  const seen = (n: NarrativeCard) => new Date(launchedAt(n)).getTime()
  const desc = (a: number | null | undefined, b: number | null | undefined) =>
    (b ?? -Infinity) - (a ?? -Infinity)
  if (view === 'highest') {
    return copy.sort(
      (a, b) => desc(a.r0, b.r0) || desc(a.v_abn, b.v_abn) || seen(b) - seen(a),
    )
  }
  if (view === 'latest') {
    return copy.sort(
      (a, b) => seen(b) - seen(a) || desc(a.r0, b.r0) || desc(a.v_abn, b.v_abn),
    )
  }
  if (view === 'updated') {
    return copy.sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
        desc(a.r0, b.r0) ||
        desc(a.v_abn, b.v_abn),
    )
  }
  if (view === 'archived') {
    return copy.sort(
      (a, b) =>
        new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime() ||
        desc(a.r0, b.r0),
    )
  }
  return copy.sort(
    (a, b) => seen(b) - seen(a) || desc(a.r0, b.r0) || desc(a.v_abn, b.v_abn),
  )
}

/** Forming (R0 1–2) or Outbreak (R0 above 2). A stage label alone does not count. */
const LEFT_EARLY_SQL = `(n.sentiment_band IN ('endemic', 'outbreak'))`

function ageClauseForView(view: PulseView): string {
  if (view === 'highest' || view === 'latest') {
    return 'AND COALESCE(n.created_at, n.updated_at) >= ?'
  }
  if (view === 'updated') {
    return `AND n.updated_at >= ? AND COALESCE(n.created_at, n.updated_at) < ? AND ${LEFT_EARLY_SQL}`
  }
  return `AND COALESCE(n.created_at, n.updated_at) < ? AND (n.updated_at < ? OR NOT ${LEFT_EARLY_SQL})`
}

function ageBindsForView(view: PulseView, cutoff: string): string[] {
  if (view === 'updated' || view === 'archived') return [cutoff, cutoff]
  return [cutoff]
}

/** Already on the board, refreshed inside 24h, and no longer Early. */
function isNarrativeRefreshed(n: {
  created_at?: string
  updated_at: string
  stage?: string | null
  sentiment_band?: string | null
}): boolean {
  return (
    isNarrativeActive(n.updated_at) &&
    !isNarrativeLaunchedRecently(launchedAt(n)) &&
    hasLeftEarly(n)
  )
}

function memoryShelf(all: NarrativeCard[], view: PulseView): NarrativeCard[] {
  if (view === 'archived') {
    return all.filter((n) => isNarrativeArchived(n))
  }
  if (view === 'updated') {
    return all.filter((n) => isNarrativeRefreshed(n))
  }
  if (view === 'latest' || view === 'highest') {
    return all.filter((n) => isNarrativeLaunchedRecently(launchedAt(n)))
  }
  return all.filter((n) => isNarrativeActive(n.updated_at))
}

/** First visit stamps a public code. Later reads keep the code already stored. */
async function stampShareCodes(narratives: Narrative[]): Promise<void> {
  const missing = narratives.filter((n) => !n.share_code)
  if (!missing.length) return
  const db = await getDb()
  if (db) await ensureHandleAndShareSchema(db)
  if (!db) {
    const used = new Set(
      memoryListPulse()
        .map((n) => n.share_code)
        .filter((code) => code.length > 0),
    )
    for (const narrative of missing) {
      let code = newShareCode()
      while (used.has(code)) code = newShareCode()
      narrative.share_code = code
      used.add(code)
    }
    return
  }
  for (const narrative of missing) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const code = newShareCode()
      try {
        await dbRun(
          db,
          `UPDATE narratives
           SET share_code = ?
           WHERE id = ? AND (share_code IS NULL OR share_code = '')`,
          [code, narrative.id],
        )
        const row = await dbFirst<{ share_code: string | null }>(
          db,
          `SELECT share_code FROM narratives WHERE id = ?`,
          [narrative.id],
        )
        if (row?.share_code) {
          narrative.share_code = String(row.share_code)
          break
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!/unique/i.test(message)) throw error
      }
    }
  }
}

/** Direction of the impression line on the chart. One sample is no change. */
async function loadNarrativeTrends(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  narratives: Array<{ id: string; signalIds: string[] }>,
  signals: Map<
    string,
    { id: string; engagement: number; occurred_at: string }
  >,
): Promise<Map<string, NarrativeTrend>> {
  const signalIds = [
    ...new Set(narratives.flatMap((n) => n.signalIds)),
  ]
  const since = new Date(Date.now() - 72 * 3600_000).toISOString()
  const tickRows = signalIds.length
    ? await dbAllInChunks<{
        signal_id: string
        engagement: number | string | null
        observed_at: string
      }>(
        db,
        (inSql) =>
          `SELECT signal_id, engagement, observed_at
           FROM signal_engagement_ticks
           WHERE signal_id IN ${inSql}
             AND observed_at >= ?`,
        signalIds,
        [since],
      )
    : []
  const ticksBySignal = new Map<
    string,
    Array<{ t: number; engagement: number; signalId: string }>
  >()
  for (const row of tickRows) {
    const id = String(row.signal_id)
    const list = ticksBySignal.get(id) ?? []
    list.push({
      t: Date.parse(String(row.observed_at)),
      engagement: Number(row.engagement) || 0,
      signalId: id,
    })
    ticksBySignal.set(id, list)
  }

  const trends = new Map<string, NarrativeTrend>()
  for (const narrative of narratives) {
    const linked = narrative.signalIds
      .map((id) => signals.get(id))
      .filter((s): s is NonNullable<typeof s> => s != null)
    const ticks = narrative.signalIds.flatMap(
      (id) => ticksBySignal.get(id) ?? [],
    )
    const { points } = buildMentionSeries(
      linked.map((s) => ({
        id: s.id,
        source: 'news',
        source_id: s.id,
        body: '',
        url: null,
        entities: [],
        engagement: s.engagement,
        occurred_at: s.occurred_at,
      })),
      ticks,
    )
    trends.set(narrative.id, impressionDirection(points))
  }
  return trends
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
    await dbAllInChunks<{
      id: string
      source: string
      source_id: string
      url: string | null
      engagement: number | string | null
      occurred_at: string
    }>(
      db,
      (inSql) =>
        `SELECT id, source, source_id, url, engagement, occurred_at FROM signals WHERE id IN ${inSql}`,
      signalIds,
    )
  ).map((r) => ({
    id: String(r.id),
    source: r.source as SignalSource,
    source_id: String(r.source_id),
    url: r.url == null ? null : String(r.url),
    engagement: Number(r.engagement) || 0,
    occurred_at: String(r.occurred_at ?? ''),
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

  const trends = await loadNarrativeTrends(
    db,
    narratives.map((n) => ({
      id: n.id,
      signalIds: (signalsByNarrative.get(n.id) ?? []).filter(
        (id) => !isDemoSignalId(signalById.get(id)?.source_id ?? ''),
      ),
    })),
    new Map(
      signals.map((s) => [
        s.id,
        { id: s.id, engagement: s.engagement, occurred_at: s.occurred_at },
      ]),
    ),
  )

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
        source_meta: displayBadges(liveLinked).map((source) => ({
          source,
          live: true,
        })),
        cover: coverFromSignals(liveLinked),
        trend: trends.get(n.id) ?? 'flat',
      }
    })
    .filter((n): n is NarrativeCard => n != null)
    .filter(withoutRetiredSources)
}

/**
 * Paginated Pulse board (50/page).
 * latest = first seen <24h, newest first
 * updated = first seen earlier, refreshed <24h
 * highest = first-seen window, R0 first (no live price API)
 * archived = quiet for 24h, or still Early after the first 24h.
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
    reddit: 0,
    x: 0,
    youtube: 0,
  }
  const emptyViews: PulseViewCounts = {
    latest: 0,
    updated: 0,
    highest: 0,
    archived: 0,
  }

  const db = await getDb()
  if (!db) {
    let all = memoryListPulse().filter(withoutRetiredSources)
    if (source !== 'all') {
      all = all.filter((n) => cardMatchesSource(n, source))
    }
    const launched = all.filter((n) =>
      isNarrativeLaunchedRecently(launchedAt(n)),
    )
    const refreshed = all.filter((n) => isNarrativeRefreshed(n))
    const archived = all.filter((n) => isNarrativeArchived(n))
    const pool =
      view === 'archived'
        ? archived
        : view === 'updated'
          ? refreshed
          : launched
    const sorted = sortMemoryForView(pool, view)
    const counts = includeCounts
      ? await getPulseSourceCounts(view)
      : emptyCounts
    const viewCounts = includeCounts
      ? {
          latest: launched.length,
          updated: refreshed.length,
          highest: launched.length,
          archived: archived.length,
        }
      : emptyViews
    const pageRows = sorted.slice(offset, offset + pageSize)
    await stampShareCodes(pageRows)
    return {
      narratives: pageRows,
      total: sorted.length,
      page,
      pageSize,
      counts,
      viewCounts,
      view,
    }
  }

  const [counts, viewCounts] = await Promise.all([
    includeCounts ? getPulseSourceCounts(view) : Promise.resolve(emptyCounts),
    includeCounts
      ? getPulseViewCounts(source)
      : Promise.resolve(emptyViews),
  ])

  const total =
    view === 'archived'
      ? viewCounts.archived
      : view === 'updated'
        ? viewCounts.updated
        : view === 'highest'
          ? viewCounts.highest
          : viewCounts.latest

  const sourceClause = sourceMembershipSql(source)
  const ageClause = ageClauseForView(view)
  const cutoffs = ageBindsForView(view, cutoff)
  const sourceBinds = source === 'x' || source === 'youtube' ? [source] : []
  const binds: unknown[] = [...sourceBinds, ...cutoffs, pageSize, offset]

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

  await stampShareCodes(rows)
  await scoreUnscored(rows)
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

/** Stories the visitor hearted. Order follows the cookie, capped at 40. */
export async function getNarrativesByIds(ids: string[]): Promise<NarrativeCard[]> {
  const unique = [...new Set(ids)].slice(0, 40)
  if (!unique.length) return []
  const db = await getDb()
  if (!db) {
    const byId = new Map(memoryListPulse().map((n) => [n.id, n]))
    return unique
      .map((id) => byId.get(id))
      .filter((n): n is NarrativeCard => n != null)
  }
  const rows = await dbAllInChunks(
    db,
    (inSql) => `SELECT * FROM narratives WHERE id IN ${inSql}`,
    unique,
  )
  const mapped = rows.map(mapNarrative)
  await stampShareCodes(mapped)
  await scoreUnscored(mapped)
  const cards = await hydrateNarrativeCards(mapped)
  const byId = new Map(cards.map((n) => [n.id, n]))
  return unique
    .map((id) => byId.get(id))
    .filter((n): n is NarrativeCard => n != null)
}

export async function getNarrativeByShareCode(
  code: string,
): Promise<NarrativeCard | null> {
  const shareCode = code.trim().toLowerCase()
  if (!/^[a-z0-9]{8}$/.test(shareCode)) return null
  const db = await getDb()
  if (!db) {
    return memoryListPulse().find((n) => n.share_code === shareCode) ?? null
  }
  const row = await dbFirst(
    db,
    `SELECT * FROM narratives WHERE share_code = ?`,
    [shareCode],
  )
  if (!row) return null
  const mapped = [mapNarrative(row)]
  await scoreUnscored(mapped)
  const cards = await hydrateNarrativeCards(mapped)
  return cards[0] ?? null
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
  const mapped = [mapNarrative(row)]
  await stampShareCodes(mapped)
  await scoreUnscored(mapped)
  const cards = await hydrateNarrativeCards(mapped)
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
          .map((n) => ({ id: n.id, title: n.title, score: n.r0 ?? 0 })),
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
    r0: number | null
  }>(
    db,
    (inSql) =>
      `SELECT id, title, r0 FROM narratives WHERE id IN ${inSql}`,
    narrativeIds,
  )
  const byId = new Map(narratives.map((n) => [String(n.id), n]))
  return launches.map((l) => ({
    ...l,
    narratives: links
      .filter((link) => link.launch_id === l.id)
      .map((link) => {
        const n = byId.get(link.narrative_id)
        return {
          id: link.narrative_id,
          title: n ? String(n.title) : '',
          score: n?.r0 == null ? 0 : Number(n.r0) || 0,
        }
      })
      .filter((n) => n.title),
  }))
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
