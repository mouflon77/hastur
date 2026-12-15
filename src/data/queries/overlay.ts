import { dbAll, dbAllInChunks, dbFirst, dbRun, getDb, nowIso } from '#/data/db'
import { ensureHandleAndShareSchema } from '#/data/ensureSchema'
import {
  memoryEngagementTicksForSignals,
  memoryKeepNarrativeSignals,
  memoryLaunchById,
  memoryNarrativeById,
  memorySignalsExcept,
  memorySignalsForNarrative,
  memoryTicksForLaunch,
} from '#/data/memory'
import { mapLaunch, mapSignal } from '#/data/rows'
import type { Launch, Signal } from '#/data/types'
import { immediateSentiment, stageForBand } from '#/lib/sentiment'
import {
  distinctiveTokens,
  postsOnNarrative,
  type StoryLink,
  sameNarrative,
  sortStoryLinks,
  storyCopyKey,
  subjectPhrase,
  toStoryLink,
  uniqueStories,
} from '#/lib/storyLinks'
import { enrichLaunchValuation } from '#/modules/index/launchValuation'
import {
  buildNarrativeOverlay,
  type NarrativeOverlay,
} from '#/modules/index/overlay'

export async function getNarrativeOverlay(
  narrativeId: string,
  launchId?: string | null,
  opts?: { fetchLivePrice?: boolean },
): Promise<NarrativeOverlay> {
  const db = await getDb()
  const fetchLivePrice = opts?.fetchLivePrice !== false

  if (!db) {
    const anchor =
      memoryNarrativeById(narrativeId)?.title ??
      memorySignalsForNarrative(narrativeId)[0]?.body ??
      ''
    const loadedSignals = await keepOnNarrative(
      anchor,
      memorySignalsForNarrative(narrativeId),
      (ids) => memoryKeepNarrativeSignals(narrativeId, ids),
    )
    const { signals } = await collapseCopies(loadedSignals, (ids) =>
      memoryKeepNarrativeSignals(narrativeId, ids),
    )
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
      fetchLivePrice,
      related: relatedFromMemory(anchor, signals),
    })
  }

  const narrative = await dbFirst<{ title: string }>(
    db,
    `SELECT title FROM narratives WHERE id = ?`,
    [narrativeId],
  )

  const nSignals = await dbAll<{ signal_id: string }>(
    db,
    `SELECT signal_id FROM narrative_signals WHERE narrative_id = ?`,
    [narrativeId],
  )
  const signalIds = nSignals.map((x) => x.signal_id)
  let signals: Signal[] = []
  if (signalIds.length) {
    signals = (
      await dbAllInChunks(
        db,
        (inSql) => `SELECT * FROM signals WHERE id IN ${inSql}`,
        signalIds,
      )
    ).map(mapSignal)
  }

  const anchor = String(narrative?.title ?? signals[0]?.body ?? '')
  const loaded = signals
  const onStory = await keepOnNarrative(anchor, loaded, async (ids) => {
    const keep = new Set(ids)
    const drop = loaded.filter((signal) => !keep.has(signal.id)).map((s) => s.id)
    if (!drop.length || drop.length > 40) return
    await forgetSignalLinks(db, narrativeId, drop)
  })
  const collapsed = await collapseCopies(onStory, async (ids) => {
    const keep = new Set(ids)
    const drop = onStory.filter((signal) => !keep.has(signal.id)).map((s) => s.id)
    await forgetSignalLinks(db, narrativeId, drop)
  })
  signals = collapsed.signals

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
    try {
      launch = await enrichLaunchValuation(launch)
    } catch (error) {
      console.error('[overlay] valuation enrich failed', launch.id, error)
    }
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

  let engagementTicks: Array<{
    t: number
    engagement: number
    signalId?: string
  }> = []
  if (signalIds.length) {
    const rows = await dbAllInChunks<{
      signal_id: string
      engagement: number
      observed_at: string
    }>(
      db,
      (inSql) =>
        `SELECT signal_id, engagement, observed_at FROM signal_engagement_ticks
         WHERE signal_id IN ${inSql}
         ORDER BY observed_at ASC LIMIT 1000`,
      signalIds,
    )
    engagementTicks = rows.map((t) => ({
      t: new Date(t.observed_at).getTime(),
      engagement: Number(t.engagement) || 0,
      signalId: String(t.signal_id),
    }))
  }

  const relatedRaw = await Promise.race([
    relatedFromDb(db, narrativeId, anchor).catch((err) => {
      console.error('[overlay] related lookup skipped', err)
      return [] as StoryLink[]
    }),
    new Promise<StoryLink[]>((resolve) => {
      setTimeout(() => resolve([]), 2500)
    }),
  ])
  const sourceKeys = new Set(signals.map((signal) => storyCopyKey(signal)))
  const related = uniqueStories(relatedRaw).filter(
    (link) => !sourceKeys.has(storyCopyKey(link)),
  )
  const overlay = await buildNarrativeOverlay({
    signals,
    launch,
    ticks,
    engagementTicks,
    fetchLivePrice,
    related,
  })
  overlay.spread = await scoreSpread(
    db,
    narrativeId,
    signals,
    related,
    collapsed.collapsed,
  )
  return overlay
}

function keepOnNarrative(
  anchor: string,
  signals: Signal[],
  persist: (keepIds: string[]) => void | Promise<void>,
): Promise<Signal[]> {
  const kept = postsOnNarrative(anchor, signals)
  if (kept.length && kept.length < signals.length) {
    return Promise.resolve(persist(kept.map((signal) => signal.id))).then(
      () => kept,
    )
  }
  return Promise.resolve(kept.length ? kept : signals)
}

async function collapseCopies(
  signals: Signal[],
  persist: (keepIds: string[]) => void | Promise<void>,
): Promise<{ signals: Signal[]; collapsed: boolean }> {
  const unique = uniqueStories(signals)
  const collapsed = unique.length < signals.length
  if (collapsed) await persist(unique.map((signal) => signal.id))
  return { signals: unique, collapsed }
}

async function forgetSignalLinks(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  narrativeId: string,
  drop: string[],
) {
  for (let i = 0; i < drop.length; i += 40) {
    const chunk = drop.slice(i, i + 40)
    const marks = chunk.map(() => '?').join(', ')
    await dbRun(
      db,
      `DELETE FROM narrative_signals
       WHERE narrative_id = ? AND signal_id IN (${marks})`,
      [narrativeId, ...chunk],
    )
  }
}

function relatedAnchor(title: string, signals: Signal[]): string {
  const onStory = signals.filter((signal) => sameNarrative(title, signal.body))
  if (!onStory.length) return title
  return [title, ...onStory.map((signal) => signal.body)].join('\n')
}

function relatedFromMemory(title: string, signals: Signal[]): StoryLink[] {
  const anchor = relatedAnchor(title, signals)
  if (distinctiveTokens(anchor).length < 2 && distinctiveTokens(title).length < 2) {
    return []
  }
  const extra = memorySignalsExcept(signals.map((s) => s.id)).filter(
    (s) =>
      s.source !== 'tiktok' &&
      s.source !== 'sports' &&
      !s.source_id.startsWith('demo-') &&
      sameNarrative(anchor, s.body, title),
  )
  return sortStoryLinks(extra.map(toStoryLink)).slice(0, 12)
}

async function relatedFromDb(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  narrativeId: string,
  title: string,
): Promise<StoryLink[]> {
  const phrase = subjectPhrase(title)
  const lookup = distinctiveTokens(phrase ?? title, 3).filter(
    (token) => token.length >= 4,
  )
  if (!phrase && lookup.length < 2) return []
  if (!lookup.length) return []
  const clauses = lookup.map(() => 'body LIKE ?').join(' AND ')
  const binds: unknown[] = [
    narrativeId,
    ...lookup.map((token) => `%${token}%`),
  ]
  const rows = await dbAll<{
    id: string
    source: Signal['source']
    body: string
    url: string | null
    occurred_at: string
  }>(
    db,
    `SELECT id, source, body, url, occurred_at
     FROM signals
     WHERE source NOT IN ('tiktok', 'sports')
       AND instr(source_id, 'demo-') = 0
       AND id NOT IN (
         SELECT signal_id FROM narrative_signals WHERE narrative_id = ?
       )
       AND (${clauses})
     ORDER BY occurred_at DESC
     LIMIT 40`,
    binds,
  )
  return sortStoryLinks(
    rows
      .map((row) =>
        toStoryLink({
          id: String(row.id),
          source: row.source,
          body: String(row.body),
          url: row.url == null ? null : String(row.url),
          occurred_at: String(row.occurred_at),
        }),
      )
      .filter((link) => sameNarrative(title, link.title, title)),
  ).slice(0, 12)
}

async function scoreSpread(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  narrativeId: string,
  signals: Signal[],
  related: StoryLink[],
  force = false,
): Promise<NarrativeOverlay['spread']> {
  if (!signals.length) return null
  if (!related.length && !force) return null
  const posts = [
    ...signals.map((signal) => ({
      id: signal.id,
      source: signal.source,
      body: signal.body,
      entities: signal.entities,
      engagement: signal.engagement,
      occurredAt: new Date(signal.occurred_at).getTime(),
      createdAt: new Date(signal.occurred_at).getTime(),
    })),
    ...related.map((link) => ({
      id: link.id,
      source: link.source,
      body: link.title,
      entities: [] as string[],
      engagement: 8,
      occurredAt: new Date(link.occurred_at).getTime(),
      createdAt: new Date(link.occurred_at).getTime(),
    })),
  ]
  const scored = immediateSentiment({ posts, corpus: [] })
  const stage = stageForBand(scored.band)
  const nowAt = nowIso()
  await ensureHandleAndShareSchema(db)
  await dbRun(
    db,
    `UPDATE narratives SET
       s_conv = ?, s_fringe = ?, v_abn = ?, r0 = ?,
       r0_peak = CASE
         WHEN ? IS NOT NULL AND (r0_peak IS NULL OR ? >= r0_peak) THEN ?
         ELSE r0_peak
       END,
       r0_peak_at = CASE
         WHEN ? IS NOT NULL AND (r0_peak IS NULL OR ? >= r0_peak) THEN ?
         ELSE r0_peak_at
       END,
       sentiment_band = ?, bridge = ?,
       stage = COALESCE(?, stage)
     WHERE id = ?`,
    [
      scored.sConv,
      scored.sFringe,
      scored.vAbn,
      scored.r0,
      scored.r0,
      scored.r0,
      scored.r0,
      scored.r0,
      scored.r0,
      nowAt,
      scored.band,
      scored.bridge,
      stage,
      narrativeId,
    ],
  )
  return {
    s_conv: scored.sConv,
    s_fringe: scored.sFringe,
    v_abn: scored.vAbn,
    r0: scored.r0,
    sentiment_band: scored.band,
    bridge: scored.bridge === 1,
  }
}
