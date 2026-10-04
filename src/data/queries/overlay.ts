import { dbAll, dbAllInChunks, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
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
import {
  buildNarrativeOverlay,
  type NarrativeOverlay,
} from '#/modules/index/overlay'
import {
  distinctiveTokens,
  postsOnNarrative,
  sameNarrative,
  sortStoryLinks,
  subjectPhrase,
  toStoryLink,
  type StoryLink,
} from '#/lib/storyLinks'
import { immediateSentiment, stageForBand } from '#/lib/sentiment'
import { searchNewsForSubject } from '#/modules/ingest/news'
import type { RawSignal } from '#/data/types'
import type { Launch, Signal } from '#/data/types'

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
    const signals = await keepOnNarrative(
      anchor,
      memorySignalsForNarrative(narrativeId),
      (ids) => memoryKeepNarrativeSignals(narrativeId, ids),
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
  signals = await keepOnNarrative(anchor, loaded, async (ids) => {
    const keep = new Set(ids)
    const drop = loaded.filter((signal) => !keep.has(signal.id)).map((s) => s.id)
    if (!drop.length || drop.length > 40) return
    const marks = drop.map(() => '?').join(', ')
    await dbRun(
      db,
      `DELETE FROM narrative_signals
       WHERE narrative_id = ? AND signal_id IN (${marks})`,
      [narrativeId, ...drop],
    )
  })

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

  const related = await relatedFromDb(db, narrativeId, anchor, signals).catch(
    (err) => {
      console.error('[overlay] related lookup skipped', err)
      return [] as StoryLink[]
    },
  )
  const overlay = await buildNarrativeOverlay({
    signals,
    launch,
    ticks,
    engagementTicks,
    fetchLivePrice,
    related,
  })
  overlay.spread = await scoreSpread(db, narrativeId, signals, related)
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
  signals: Signal[],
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
  const links = rows
    .map((row) =>
      toStoryLink({
        id: String(row.id),
        source: row.source,
        body: String(row.body),
        url: row.url == null ? null : String(row.url),
        occurred_at: String(row.occurred_at),
      }),
    )
    .filter((link) => sameNarrative(title, link.title, title))
  if (phrase && links.length < 6) {
    const discovered = await discoverSubjectNews(db, phrase, [
      ...signals.map((signal) => signal.body),
      ...links.map((link) => link.title),
    ])
    links.push(...discovered)
  }
  return sortStoryLinks(links).slice(0, 12)
}

async function discoverSubjectNews(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  phrase: string,
  already: string[],
): Promise<StoryLink[]> {
  let found: RawSignal[] = []
  try {
    found = await searchNewsForSubject(phrase)
  } catch (err) {
    console.error('[overlay] subject search failed', err)
    return []
  }
  const seen = new Set(already.map((text) => text.toLowerCase().slice(0, 48)))
  const links: StoryLink[] = []
  for (const raw of found) {
    const key = raw.body.toLowerCase().slice(0, 48)
    if ([...seen].some((prev) => prev.includes(key.slice(0, 32)) || key.includes(prev.slice(0, 32)))) {
      continue
    }
    if (/google news/i.test(raw.body)) continue
    const id = await storeSubjectSignal(db, raw)
    if (!id) continue
    seen.add(key)
    links.push(
      toStoryLink({
        id,
        source: 'news',
        body: raw.body,
        url: raw.url ?? null,
        occurred_at: raw.occurred_at,
      }),
    )
    if (links.length >= 8) break
  }
  return links
}

async function storeSubjectSignal(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  raw: RawSignal,
): Promise<string | null> {
  const sourceId = raw.source_id.slice(0, 300)
  const existing = await dbFirst<{ id: string }>(
    db,
    `SELECT id FROM signals WHERE source = ? AND source_id = ?`,
    [raw.source, sourceId],
  )
  if (existing?.id) return String(existing.id)
  const id = newId()
  await dbRun(
    db,
    `INSERT OR IGNORE INTO signals
      (id, source, source_id, body, url, entities, engagement, occurred_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      raw.source,
      sourceId,
      raw.body,
      raw.url,
      JSON.stringify(raw.entities ?? []),
      raw.engagement,
      raw.occurred_at,
      nowIso(),
    ],
  )
  return id
}

async function scoreSpread(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  narrativeId: string,
  signals: Signal[],
  related: StoryLink[],
): Promise<NarrativeOverlay['spread']> {
  if (!related.length) return null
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
  await dbRun(
    db,
    `UPDATE narratives SET
       s_conv = ?, s_fringe = ?, v_abn = ?, r0 = ?,
       sentiment_band = ?, bridge = ?,
       stage = COALESCE(?, stage)
     WHERE id = ?`,
    [
      scored.sConv,
      scored.sFringe,
      scored.vAbn,
      scored.r0,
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
