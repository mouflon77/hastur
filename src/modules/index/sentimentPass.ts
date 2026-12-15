import {
  dbAll,
  dbAllInChunks,
  dbRun,
  getDb,
  newId,
  nowIso,
  parseJsonArray,
} from '#/data/db'
import { ensureHandleAndShareSchema } from '#/data/ensureSchema'
import { invalidateLeaderboardSnapshots } from '#/data/queries/leaderboard'
import {
  memoryApplySentiment,
  memoryEngagementTicksForSignals,
  memoryListEmbeddings,
  memoryListFrameBaselines,
  memoryNarrativesInWindow,
  memoryPutEmbeddings,
  memorySignalsForNarrative,
  memorySignalsSince,
  memoryUpsertFrameBaseline,
} from '#/data/memory'
import type { Category, SentimentBand, SignalSource } from '#/data/types'
import { pulseActiveCutoffIso } from '#/lib/pulseShelf'
import {
  abnormalVelocity,
  bridgeWeight,
  convergenceScore,
  EMBED_MODEL,
  FRINGE_FRAMES,
  framesIn,
  fringeRatio,
  halfLifeHours,
  hourBucket,
  immediateSentiment,
  indexPosts,
  reproductionNumber,
  type SentimentPost,
  type SentimentTick,
  stageForBand,
  susceptibleCount,
  topicVelocity,
} from '#/lib/sentiment'
import { uniqueStories } from '#/lib/storyLinks'
import { geminiEmbedBatch, getGeminiKey } from '#/modules/index/gemini'
import { evaluateMemeFit } from '#/modules/index/lore'

const MAX_NARRATIVES = 50
const MAX_POSTS = 40
const MAX_NEW_EMBEDS = 40
const WEEK_MS = 7 * 24 * 3600_000

type HasturDb = NonNullable<Awaited<ReturnType<typeof getDb>>>

/**
 * Score Latest/Updated narratives only. Caps the pass so a refresh cannot
 * blow the Worker CPU budget or the Gemini embed quota.
 */
export async function scoreActiveNarratives(
  now = Date.now(),
  opts?: { limit?: number; embeds?: number; staleFirst?: boolean },
): Promise<number> {
  const db = await getDb()
  if (!db) return scoreMemory(now)
  try {
    await ensureHandleAndShareSchema(db)
    const corpus = indexPosts(await loadCorpus(db, now))
    const historical = await refreshFrameBaselines(db, now)
    const susceptible = await loadSusceptible(db, now)
    const rows = await pickNarratives(db, now, opts)
    let embedBudget = opts?.embeds ?? MAX_NEW_EMBEDS
    for (const row of rows) {
      embedBudget = await scoreNarrativeRow(
        db,
        row,
        historical,
        susceptible,
        embedBudget,
        corpus,
        now,
      )
    }
    if (rows.length > 0) {
      await invalidateLeaderboardSnapshots('r0')
    }
    return rows.length
  } catch (err) {
    console.error('sentiment pass failed', err)
    return 0
  }
}

async function pickNarratives(
  db: HasturDb,
  now: number,
  opts?: { limit?: number; staleFirst?: boolean },
): Promise<Array<{ id: string; category: Category }>> {
  const cutoff = pulseActiveCutoffIso(now)
  const limit = opts?.limit ?? MAX_NARRATIVES
  const rows = opts?.staleFirst
    ? await dbAll<{ id: string; category: Category }>(
        db,
        `SELECT n.id, n.category
         FROM narratives n
         LEFT JOIN (
           SELECT narrative_id, MAX(observed_at) AS observed_at
           FROM narrative_sentiment
           GROUP BY narrative_id
         ) s ON s.narrative_id = n.id
         WHERE COALESCE(n.created_at, n.updated_at) >= ? OR n.updated_at >= ?
         ORDER BY (n.r0 IS NULL) DESC, s.observed_at ASC
         LIMIT ?`,
        [cutoff, cutoff, limit],
      )
    : await dbAll<{ id: string; category: Category }>(
        db,
        `SELECT n.id, n.category
         FROM narratives n
         WHERE COALESCE(n.created_at, n.updated_at) >= ? OR n.updated_at >= ?
         ORDER BY n.r0 IS NULL DESC, n.updated_at DESC
         LIMIT ?`,
        [cutoff, cutoff, limit],
      )
  return rows.map((r) => ({ id: String(r.id), category: r.category }))
}

async function loadSusceptible(
  db: HasturDb,
  now: number,
): Promise<Record<Category, number>> {
  const since = new Date(now - WEEK_MS).toISOString()
  const row = await dbAll<{ news: number; sports: number; social: number }>(
    db,
    `SELECT
       SUM(CASE WHEN source = 'news' THEN 1 ELSE 0 END) AS news,
       SUM(CASE WHEN source = 'sports' THEN 1 ELSE 0 END) AS sports,
       SUM(CASE WHEN source IN ('x', 'youtube', 'tiktok') THEN 1 ELSE 0 END) AS social
     FROM signals
     WHERE occurred_at >= ?`,
    [since],
  )
  const r = row[0]
  return {
    news: susceptibleCount(Number(r?.news) || 0),
    sports: susceptibleCount(Number(r?.sports) || 0),
    social: susceptibleCount(Number(r?.social) || 0),
  }
}

async function refreshFrameBaselines(
  db: HasturDb,
  now: number,
): Promise<Record<string, number>> {
  const day = utcDay(now)
  const since = new Date(now - 24 * 3600_000).toISOString()
  const bodies = await dbAll<{ body: string }>(
    db,
    `SELECT body FROM signals
     WHERE source = 'x' AND occurred_at >= ?
     ORDER BY occurred_at DESC
     LIMIT 400`,
    [since],
  )
  const counts = countFrames(bodies.map((b) => String(b.body)))
  for (const frame of FRINGE_FRAMES) {
    await dbRun(
      db,
      `INSERT INTO frame_baselines (frame, day, niche_hits) VALUES (?, ?, ?)
       ON CONFLICT(frame, day) DO UPDATE SET niche_hits = excluded.niche_hits`,
      [frame.id, day, counts[frame.id] ?? 0],
    )
  }
  const avgs = await dbAll<{ frame: string; avg_hits: number }>(
    db,
    `SELECT frame, AVG(niche_hits) AS avg_hits
     FROM frame_baselines
     WHERE day < ?
     GROUP BY frame`,
    [day],
  )
  const historical: Record<string, number> = {}
  for (const row of avgs) historical[String(row.frame)] = Number(row.avg_hits) || 0
  return historical
}

async function loadCorpus(db: HasturDb, now: number): Promise<SentimentPost[]> {
  const since = new Date(now - 24 * 3600_000).toISOString()
  const rows = await dbAll<{
    id: string
    source: string
    body: string
    entities: string
    engagement: number
    occurred_at: string
    created_at: string
  }>(
    db,
    `SELECT id, source, body, entities, engagement, occurred_at, created_at
     FROM signals
     WHERE occurred_at >= ?
       AND source NOT IN ('tiktok', 'sports')
       AND source_id NOT LIKE 'demo-%'
     ORDER BY occurred_at DESC
     LIMIT 250`,
    [since],
  )
  return rows.map(rowToPost)
}

function rowToPost(row: {
  id: string
  source: string
  body: string
  entities: string
  engagement?: number
  occurred_at: string
  created_at?: string
}): SentimentPost {
  return {
    id: String(row.id),
    source: row.source as SignalSource,
    body: String(row.body),
    entities: parseJsonArray(row.entities),
    engagement: Number(row.engagement) || 0,
    occurredAt: new Date(row.occurred_at).getTime(),
    createdAt: new Date(row.created_at || row.occurred_at).getTime(),
  }
}
async function scoreNarrativeRow(
  db: HasturDb,
  row: { id: string; category: Category },
  historical: Record<string, number>,
  susceptible: Record<Category, number>,
  embedBudget: number,
  corpus: ReturnType<typeof indexPosts>,
  now: number,
): Promise<number> {
  const signalRows = await dbAll<{
    id: string
    source: string
    body: string
    entities: string
    engagement: number
    occurred_at: string
    created_at: string
  }>(
    db,
    `SELECT s.id, s.source, s.body, s.entities, s.engagement, s.occurred_at, s.created_at
     FROM signals s
     JOIN narrative_signals ns ON ns.signal_id = s.id
     WHERE ns.narrative_id = ?
     ORDER BY s.occurred_at DESC
     LIMIT ?`,
    [row.id, MAX_POSTS],
  )
  const posts = uniqueStories(signalRows.map(rowToPost))
  const quick = immediateSentiment({ posts, corpus, now })
  await writeNarrativeScores(db, row.id, {
    sConv: quick.sConv,
    sFringe: quick.sFringe,
    vAbn: quick.vAbn,
    beta: quick.beta,
    gamma: quick.gamma,
    r0: quick.r0,
    band: quick.band,
    bridge: quick.bridge,
  }, posts.length)
  const ids = posts.map((p) => p.id)
  const tickRows = await dbAllInChunks<{
    signal_id: string
    engagement: number
    observed_at: string
  }>(
    db,
    (inSql) =>
      `SELECT signal_id, engagement, observed_at FROM signal_engagement_ticks
       WHERE signal_id IN ${inSql}`,
    ids,
  )
  const ticks = groupTicks(tickRows)
  let budget = embedBudget
  const vectors = new Map<string, number[]>()
  if (ids.length && budget > 0 && getGeminiKey()) {
    const cached = await dbAllInChunks<{ signal_id: string; vector_json: string }>(
      db,
      (inSql) =>
        `SELECT signal_id, vector_json FROM signal_embeddings
         WHERE signal_id IN ${inSql} AND model = ?`,
      ids,
      [EMBED_MODEL],
    )
    for (const c of cached) {
      const parsed = parseVector(c.vector_json)
      if (parsed) vectors.set(String(c.signal_id), parsed)
    }
    const missing = posts.filter((p) => !vectors.has(p.id)).slice(0, budget)
    if (missing.length) {
      try {
        const embedded = await geminiEmbedBatch(missing.map((p) => p.body))
        const observed = nowIso()
        for (let i = 0; i < missing.length; i++) {
          const vector = embedded[i]
          const post = missing[i]
          if (!vector || !post) continue
          vectors.set(post.id, vector)
          await dbRun(
            db,
            `INSERT INTO signal_embeddings (signal_id, model, vector_json, embedded_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(signal_id) DO UPDATE SET
               model = excluded.model,
               vector_json = excluded.vector_json,
               embedded_at = excluded.embedded_at`,
            [post.id, EMBED_MODEL, JSON.stringify(vector), observed],
          )
        }
        budget -= missing.length
      } catch (err) {
        console.error('embed batch failed', err)
      }
    }
  }

  const scored = computeScores(
    posts,
    ticks,
    vectors,
    historical,
    susceptible[row.category] ?? 0,
    corpus,
    now,
  )
  await writeNarrativeScores(db, row.id, scored, posts.length)
  return budget
}

async function scoreMemory(now: number): Promise<number> {
  const cutoff = pulseActiveCutoffIso(now)
  const historical = refreshMemoryBaselines(now)
  const since = now - WEEK_MS
  const recent = memorySignalsSince(new Date(since).toISOString())
  const susceptible = {
    news: susceptibleCount(recent.filter((s) => s.source === 'news').length),
    sports: susceptibleCount(recent.filter((s) => s.source === 'sports').length),
    social: susceptibleCount(
      recent.filter((s) => s.source === 'x' || s.source === 'youtube' || s.source === 'tiktok')
        .length,
    ),
  }
  const corpus = indexPosts(
    recent
      .filter((s) => s.source !== 'tiktok' && s.source !== 'sports')
      .slice(0, 250)
      .map((s) => ({
        id: s.id,
        source: s.source,
        body: s.body,
        entities: s.entities,
        engagement: s.engagement,
        occurredAt: new Date(s.occurred_at).getTime(),
        createdAt: new Date(s.occurred_at).getTime(),
      })),
  )
  const rows = memoryNarrativesInWindow(cutoff).slice(0, MAX_NARRATIVES)
  for (const row of rows) {
    const signals = memorySignalsForNarrative(row.id).slice(0, MAX_POSTS)
    const posts: SentimentPost[] = uniqueStories(signals.map((s) => ({
      id: s.id,
      source: s.source,
      body: s.body,
      entities: s.entities,
      engagement: s.engagement,
      occurredAt: new Date(s.occurred_at).getTime(),
      createdAt: new Date(s.occurred_at).getTime(),
    })))
    const tickRows = memoryEngagementTicksForSignals(posts.map((p) => p.id))
    const ticks = groupTicks(
      tickRows.map((t) => ({
        signal_id: t.signal_id,
        engagement: t.engagement,
        observed_at: t.observed_at,
      })),
    )
    const cached = memoryListEmbeddings(EMBED_MODEL, posts.map((p) => p.id))
    const vectors = new Map(cached.map((e) => [e.signal_id, e.vector]))
    if (getGeminiKey()) {
      const missing = posts.filter((p) => !vectors.has(p.id)).slice(0, MAX_NEW_EMBEDS)
      if (missing.length) {
        try {
          const embedded = await geminiEmbedBatch(missing.map((p) => p.body))
          const saved: Array<{ signal_id: string; vector: number[] }> = []
          for (let i = 0; i < missing.length; i++) {
            const vector = embedded[i]
            const post = missing[i]
            if (!vector || !post) continue
            vectors.set(post.id, vector)
            saved.push({ signal_id: post.id, vector })
          }
          memoryPutEmbeddings(EMBED_MODEL, saved)
        } catch (err) {
          console.error('embed batch failed', err)
        }
      }
    }
    const scored = computeScores(
      posts,
      ticks,
      vectors,
      historical,
      susceptible[row.category] ?? 0,
      corpus,
      now,
    )
    const stage = stageForBand(scored.band)
    memoryApplySentiment(row.id, {
      s_conv: scored.sConv,
      s_fringe: scored.sFringe,
      v_abn: scored.vAbn,
      r0: scored.r0,
      sentiment_band: scored.band,
      bridge: scored.bridge === 1,
      ...(stage ? { stage } : {}),
    })
  }
  return rows.length
}

/** Fill blank scores on the stories currently on screen, using other recent news. No embeddings. */
export async function fillMissingSentiment(
  narrativeIds: string[],
  now = Date.now(),
): Promise<
  Array<{
    id: string
    s_conv: number
    s_fringe: number
    v_abn: number
    r0: number
    sentiment_band: string
    bridge: boolean
    stage: string | null
  }>
> {
  const ids = [...new Set(narrativeIds)].filter(Boolean).slice(0, MAX_NARRATIVES)
  if (!ids.length) return []
  const db = await getDb()
  if (!db) return []
  const written: Array<{
    id: string
    s_conv: number
    s_fringe: number
    v_abn: number
    r0: number
    sentiment_band: string
    bridge: boolean
    stage: string | null
  }> = []
  try {
    await ensureHandleAndShareSchema(db)
    const corpus = indexPosts(await loadCorpus(db, now))
    const links = await dbAllInChunks<{ narrative_id: string; signal_id: string }>(
      db,
      (inSql) =>
        `SELECT narrative_id, signal_id FROM narrative_signals WHERE narrative_id IN ${inSql}`,
      ids,
    )
    const signalIds = [...new Set(links.map((link) => String(link.signal_id)))]
    const signalRows = await dbAllInChunks<{
      id: string
      source: string
      body: string
      entities: string
      engagement: number
      occurred_at: string
      created_at: string
    }>(
      db,
      (inSql) =>
        `SELECT id, source, body, entities, engagement, occurred_at, created_at
         FROM signals WHERE id IN ${inSql}`,
      signalIds,
    )
    const bySignal = new Map(signalRows.map((row) => [String(row.id), rowToPost(row)]))
    const grouped = new Map<string, SentimentPost[]>()
    for (const link of links) {
      const post = bySignal.get(String(link.signal_id))
      if (!post) continue
      const narrativeId = String(link.narrative_id)
      const list = grouped.get(narrativeId) ?? []
      if (list.length < MAX_POSTS) list.push(post)
      grouped.set(narrativeId, list)
    }
    for (const id of ids) {
      const scored = immediateSentiment({
        posts: uniqueStories(grouped.get(id) ?? []),
        corpus,
        now,
      })
      const stage = stageForBand(scored.band)
      written.push({
        id,
        s_conv: scored.sConv,
        s_fringe: scored.sFringe,
        v_abn: scored.vAbn,
        r0: scored.r0,
        sentiment_band: scored.band,
        bridge: scored.bridge === 1,
        stage,
      })
      const nowAt = nowIso()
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
         WHERE id = ? AND r0 IS NULL`,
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
          id,
        ],
      )
    }
  } catch (err) {
    console.error('fill sentiment failed', err)
  }
  return written
}

function refreshMemoryBaselines(now: number): Record<string, number> {
  const day = utcDay(now)
  const since = new Date(now - 24 * 3600_000).toISOString()
  const bodies = memorySignalsSince(since, 'x').slice(0, 400).map((s) => s.body)
  const counts = countFrames(bodies)
  for (const frame of FRINGE_FRAMES) {
    memoryUpsertFrameBaseline(frame.id, day, counts[frame.id] ?? 0)
  }
  const historical: Record<string, number> = {}
  const prior = memoryListFrameBaselines().filter((b) => b.day < day)
  for (const frame of FRINGE_FRAMES) {
    const rows = prior.filter((b) => b.frame === frame.id)
    if (!rows.length) continue
    historical[frame.id] = rows.reduce((n, b) => n + b.niche_hits, 0) / rows.length
  }
  return historical
}

function computeScores(
  posts: SentimentPost[],
  ticks: Map<string, SentimentTick[]>,
  vectors: Map<string, number[]>,
  historical: Record<string, number>,
  susceptible: number,
  corpus: ReturnType<typeof indexPosts>,
  now: number,
) {
  const quick = immediateSentiment({ posts, corpus, now })
  const vAbn = topicVelocity(
    posts.map((p) => abnormalVelocity(ticks.get(p.id) ?? [], now)),
  )
  const lives = posts
    .map((p) => halfLifeHours(ticks.get(p.id) ?? []))
    .filter((n): n is number => n != null)
  const half =
    lives.length > 0 ? lives.reduce((n, x) => n + x, 0) / lives.length : null
  const hour = hourBucket(now)
  const nowVecs: number[][] = []
  const prevVecs: number[][] = []
  for (const post of posts) {
    const vector = vectors.get(post.id)
    if (!vector) continue
    const bucket = hourBucket(post.occurredAt)
    if (bucket === hour) nowVecs.push(vector)
    else if (bucket === hour - 1) prevVecs.push(vector)
  }
  const infected = posts.filter((p) => {
    const series = ticks.get(p.id) ?? []
    return series.some((t) => now - t.t <= 6 * 3600_000)
  }).length
  const arrivals1h = posts.filter((p) => now - p.createdAt <= 3600_000).length
  const arrivals6h = posts.filter((p) => now - p.createdAt <= 6 * 3600_000).length
  const effectiveArrivals =
    arrivals1h > 0
      ? arrivals1h
      : arrivals6h > 0
        ? arrivals6h * 0.45
        : vAbn != null && vAbn > 1.15
          ? 0.35
          : 0.15
  const sir =
    susceptible <= 0
      ? { beta: null, gamma: null, r0: null, band: null }
      : reproductionNumber({
          vAbn: vAbn ?? quick.vAbn,
          newArrivals: effectiveArrivals,
          infected: Math.max(infected, 1),
          halfLife: half,
        })
  const lexicon = fringeRatio(posts, historical, now)
  const weight = bridgeWeight(posts, now)
  const memeFit = evaluateMemeFit({
    title: posts[0]?.body ?? '',
    body: posts.map((p) => p.body).join(' '),
  })
  const sirBeta =
    sir.beta != null
      ? sir.beta * weight.multiplier * memeFit.betaMultiplier
      : null
  const gamma = sir.gamma ?? quick.gamma
  const sirR0 =
    sirBeta != null && gamma != null && gamma > 0 ? sirBeta / gamma : null
  // Blend time-series SIR R0 with immediate cross-corpus R0 so a story >60m old
  // that is still actively echoed across outlets does not collapse to 0.00.
  const latestPostAt = posts.reduce(
    (max, p) => (p.occurredAt > max ? p.occurredAt : max),
    0,
  )
  const ageHours =
    latestPostAt > 0 ? Math.max(0, (now - latestPostAt) / 3600_000) : 6
  const decayFactor = Math.pow(0.5, ageHours / 12)
  const blendedQuickR0 = quick.r0 * Math.max(0.25, decayFactor)
  const r0 =
    sirR0 != null ? Math.max(sirR0, blendedQuickR0) : quick.r0
  const beta = sirBeta != null ? Math.max(sirBeta, quick.beta * Math.max(0.25, decayFactor)) : quick.beta
  const band: SentimentBand | null =
    r0 == null
      ? null
      : r0 > 2
        ? 'outbreak'
        : r0 >= 1
          ? 'endemic'
          : 'controlled'
  return {
    sConv: convergenceScore(nowVecs, prevVecs) ?? quick.sConv,
    sFringe: lexicon != null && lexicon > 0 ? lexicon : quick.sFringe,
    vAbn: vAbn ?? quick.vAbn,
    beta,
    gamma,
    r0,
    band,
    bridge: weight.flag || quick.bridge,
  }
}

function writeNarrativeScores(
  db: HasturDb,
  narrativeId: string,
  scored: {
    sConv: number | null
    sFringe: number | null
    vAbn: number | null
    beta: number | null
    gamma: number | null
    r0: number | null
    band: string | null
    bridge: number
  },
  sampleN: number,
) {
  const stage = stageForBand(
    scored.band === 'controlled' || scored.band === 'endemic' || scored.band === 'outbreak'
      ? scored.band
      : null,
  )
  const observed = nowIso()
  return dbRun(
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
      observed,
      scored.band,
      scored.bridge,
      stage,
      narrativeId,
    ],
  ).then(() =>
    dbRun(
      db,
      `INSERT INTO narrative_sentiment
        (id, narrative_id, observed_at, s_conv, s_fringe, v_abn, beta, gamma, r0, bridge, band, sample_n)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(),
        narrativeId,
        observed,
        scored.sConv,
        scored.sFringe,
        scored.vAbn,
        scored.beta,
        scored.gamma,
        scored.r0,
        scored.bridge,
        scored.band,
        sampleN,
      ],
    ),
  )
}
function groupTicks(
  rows: Array<{ signal_id: string; engagement: number; observed_at: string }>,
): Map<string, SentimentTick[]> {
  const ticks = new Map<string, SentimentTick[]>()
  for (const row of rows) {
    const list = ticks.get(row.signal_id) ?? []
    list.push({
      t: new Date(row.observed_at).getTime(),
      engagement: Number(row.engagement) || 0,
    })
    ticks.set(String(row.signal_id), list)
  }
  return ticks
}

function countFrames(bodies: string[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const body of bodies) {
    for (const frame of framesIn(body)) {
      counts[frame] = (counts[frame] ?? 0) + 1
    }
  }
  return counts
}

function parseVector(raw: string): number[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length < 8) return null
    const nums = parsed.map(Number)
    return nums.every((n) => Number.isFinite(n)) ? nums : null
  } catch {
    return null
  }
}

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}
