import {
  asBool,
  dbAll,
  dbFirst,
  dbRun,
  getDb,
  newId,
  nowIso,
} from '#/data/db'
import {
  memoryAddMatchExample,
  memoryDeleteMatchExample,
  memoryGetMatchBrain,
  memoryUpdateMatchBrain,
} from '#/data/memory'
import { listMatchRules } from '#/data/queries/matchRules'
import { mapMatchExample } from '#/data/rows'
import type { MatchBrain, MatchExample, MatchExampleLabel } from '#/data/types'
import { DEFAULT_MATCH_PROMPT } from '#/modules/index/matchBrief'
import { contextFromBrain, setMatchContext } from '#/modules/index/match'

export async function getMatchBrain(): Promise<MatchBrain> {
  const db = await getDb()
  if (!db) return memoryGetMatchBrain()

  let brain = await dbFirst(db, `SELECT * FROM match_brain WHERE id = 1`)
  const examples = (
    await dbAll(
      db,
      `SELECT * FROM match_examples ORDER BY created_at DESC LIMIT 100`,
    )
  ).map(mapMatchExample)
  const rules = await listMatchRules()

  if (!brain) {
    const updated_at = nowIso()
    await dbRun(
      db,
      `INSERT INTO match_brain (id, prompt, min_score, use_gemini, updated_at)
       VALUES (1, ?, 18, 1, ?)`,
      [DEFAULT_MATCH_PROMPT, updated_at],
    )
    return {
      prompt: DEFAULT_MATCH_PROMPT,
      min_score: 18,
      use_gemini: true,
      examples,
      rules,
      updated_at,
    }
  }

  return {
    prompt: String(brain.prompt || DEFAULT_MATCH_PROMPT),
    min_score: Number(brain.min_score) || 18,
    use_gemini: asBool(brain.use_gemini) || brain.use_gemini == null,
    examples,
    rules,
    updated_at: String(brain.updated_at ?? nowIso()),
  }
}

export async function updateMatchBrain(patch: {
  prompt?: string
  min_score?: number
  use_gemini?: boolean
}): Promise<MatchBrain> {
  const db = await getDb()
  if (!db) {
    const brain = memoryUpdateMatchBrain(patch)
    setMatchContext(contextFromBrain(brain))
    return brain
  }

  const current = await getMatchBrain()
  const next = {
    prompt: patch.prompt ?? current.prompt,
    min_score: patch.min_score ?? current.min_score,
    use_gemini: patch.use_gemini ?? current.use_gemini,
    updated_at: nowIso(),
  }
  await dbRun(
    db,
    `INSERT INTO match_brain (id, prompt, min_score, use_gemini, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       prompt = excluded.prompt,
       min_score = excluded.min_score,
       use_gemini = excluded.use_gemini,
       updated_at = excluded.updated_at`,
    [next.prompt, next.min_score, next.use_gemini ? 1 : 0, next.updated_at],
  )
  const brain = await getMatchBrain()
  setMatchContext(contextFromBrain(brain))
  return brain
}

export async function addMatchExample(input: {
  label: MatchExampleLabel
  lore_text: string
  coin_symbol: string
  coin_name?: string
  coin_address?: string | null
  understanding?: string | null
  note?: string | null
}): Promise<MatchExample> {
  const db = await getDb()
  if (!db) {
    const row = memoryAddMatchExample(input)
    setMatchContext(contextFromBrain(memoryGetMatchBrain()))
    return row
  }

  const row: MatchExample = {
    id: newId(),
    label: input.label,
    lore_text: input.lore_text.trim(),
    coin_symbol: input.coin_symbol.trim().replace(/^\$/, '').toUpperCase(),
    coin_name: (input.coin_name ?? '').trim(),
    coin_address: input.coin_address?.trim() || null,
    understanding: input.understanding?.trim() || null,
    note: input.note?.trim() || null,
    created_at: nowIso(),
  }
  await dbRun(
    db,
    `INSERT INTO match_examples
      (id, label, lore_text, coin_symbol, coin_name, coin_address, understanding, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.label,
      row.lore_text,
      row.coin_symbol,
      row.coin_name,
      row.coin_address,
      row.understanding,
      row.note,
      row.created_at,
    ],
  )
  if (row.lore_text.length >= 8) {
    try {
      const { cacheSummaryVectors } = await import('#/modules/index/narrativeRank')
      await cacheSummaryVectors([row.lore_text])
    } catch {
      /* optional embed warm */
    }
  }
  setMatchContext(contextFromBrain(await getMatchBrain()))
  return row
}

export async function deleteMatchExample(exampleId: string): Promise<void> {
  const db = await getDb()
  if (!db) {
    memoryDeleteMatchExample(exampleId)
    setMatchContext(contextFromBrain(memoryGetMatchBrain()))
    return
  }
  await dbRun(db, `DELETE FROM match_examples WHERE id = ?`, [exampleId])
  setMatchContext(contextFromBrain(await getMatchBrain()))
}

export async function hydrateMatchContext(): Promise<MatchBrain> {
  const brain = await getMatchBrain()
  setMatchContext(contextFromBrain(brain))
  return brain
}

export type TeachCoinInput = {
  symbol: string
  name?: string
  address?: string | null
}

/** @deprecated use resolveLaunchCandidates — kept for Match Lab resolveTeachCoinFn */
export async function resolveTeachCoin(query: string): Promise<{
  symbol: string
  name: string
  address: string
  venue: string
  chain?: string
  id?: string
} | null> {
  const { resolveForPin } = await import('#/data/queries/resolveLaunch')
  const { candidates } = await resolveForPin(query)
  if (!candidates.length) return null
  const preferred =
    candidates.find((c) => c.chain === 'solana' || c.venue === 'pumpfun') ??
    candidates[0]!
  return {
    id: preferred.id,
    symbol: preferred.symbol,
    name: preferred.name,
    address: preferred.address,
    venue: preferred.venue,
    chain: preferred.chain,
  }
}

export async function draftTeachLine(input: {
  label: MatchExampleLabel
  lore_text: string
  notes?: string
  coins: TeachCoinInput[]
}): Promise<{ understanding: string; directives: string[] }> {
  const { geminiDraftTeachLine, getGeminiKey } = await import(
    '#/modules/index/gemini'
  )
  if (!getGeminiKey()) {
    throw new Error('GEMINI_API_KEY required to draft the understanding line')
  }
  const coins = input.coins.map((c) => ({
    symbol: c.symbol.replace(/^\$/, '').toUpperCase(),
    name: (c.name ?? '').trim(),
    address: c.address?.trim() || null,
  }))
  if (!coins.length) throw new Error('Add at least one coin (CA or symbol)')
  return geminiDraftTeachLine({
    label: input.label,
    lore: input.lore_text.trim(),
    notes: (input.notes ?? '').trim(),
    coins,
  })
}

export async function saveTeachBatch(input: {
  label: MatchExampleLabel
  lore_text: string
  notes?: string | null
  understanding: string
  directives?: string[]
  appendDirectives?: boolean
  coins: TeachCoinInput[]
}): Promise<MatchBrain> {
  const lore = input.lore_text.trim()
  const understanding = input.understanding.trim()
  if (!lore) throw new Error('Lore text required')
  if (!understanding) throw new Error('Understanding line required')
  if (!input.coins.length) throw new Error('Add at least one coin')

  for (const c of input.coins) {
    await addMatchExample({
      label: input.label,
      lore_text: lore,
      coin_symbol: c.symbol,
      coin_name: c.name,
      coin_address: c.address,
      understanding,
      note: input.notes,
    })
  }

  const { upsertMatchRule } = await import('#/data/queries/matchRules')
  for (const c of input.coins) {
    await upsertMatchRule({
      kind: input.label === 'good' ? 'positive' : 'negative',
      phrase: lore.slice(0, 280),
      coin_symbol: c.symbol,
      coin_name: c.name,
      coin_address: c.address,
      rationale: understanding,
      created_by: 'teach',
    })
  }

  return getMatchBrain()
}

export type MemecoinNarrativeSummary = {
  id: string
  title: string
  thesis: string
  coin_hook: string | null
  r0: number | null
  v_abn: number | null
  s_conv: number | null
  stage: string
  sentiment_band: string | null
  memeFitLabel: string | null
  memeFitKind: 'low' | 'high' | 'neutral'
  pinned?: boolean
  matchScore?: number
}

export type MemecoinAnalysisResult = {
  launch: {
    id: string
    symbol: string
    name: string
    address: string
    venue: string
    chain: string
    launched_at: string
    lifecycle_stage: string
    fdv_usd: number | null
    ath_fdv_usd: number | null
    description: string | null
    storyText: string | null
    storyFrom: 'status' | 'profile' | null
    socialUrl: string | null
  }
  attachedNarratives: MemecoinNarrativeSummary[]
  candidateNarratives: MemecoinNarrativeSummary[]
  analysis: {
    archetype: string
    memeFitScore: number
    verdict: string
    strengths: string[]
    weaknesses: string[]
    narrativeConnection: string
    suggestedPhrase: string
    suggestedRationale: string
  }
}

export async function analyzeMemecoin(
  queryOrLaunchId: string,
): Promise<MemecoinAnalysisResult> {
  const q = queryOrLaunchId.trim()
  if (!q) throw new Error('Drop a coin or paste a CA / $TICKER')

  const { mapLaunch, mapNarrative } = await import('#/data/rows')
  const { resolveForPin } = await import('#/data/queries/resolveLaunch')
  const { fillLaunchStories } = await import('#/modules/chain/tokenLore')
  const { cleanCoinStoryText } = await import('#/modules/index/narrativeRank')
  const { linkedStatus, scoreLaunchAgainstNarrative } = await import(
    '#/modules/index/match'
  )
  const { evaluateMemeFit } = await import('#/modules/index/lore')
  const { geminiAnalyzeMemecoin, getGeminiKey } = await import(
    '#/modules/index/gemini'
  )
  const { toJson } = await import('#/data/db')

  const db = await getDb()
  let launchRow: Record<string, unknown> | null = null

  if (db) {
    // 1. Check if input is an existing launch ID or exact address
    launchRow = await dbFirst<Record<string, unknown>>(
      db,
      `SELECT * FROM launches WHERE id = ? OR lower(address) = lower(?) LIMIT 1`,
      [q, q],
    )
  }

  if (!launchRow) {
    const resolved = await resolveForPin(q)
    const picked =
      resolved.candidates.find(
        (c) => c.chain === 'solana' || c.venue === 'pumpfun',
      ) ?? resolved.candidates[0]
    if (picked && db) {
      launchRow = await dbFirst<Record<string, unknown>>(
        db,
        `SELECT * FROM launches WHERE id = ? LIMIT 1`,
        [picked.id],
      )
    }
    if (!launchRow && db) {
      // Fallback search by name or symbol
      const cleanSym = q.replace(/^\$/, '')
      launchRow = await dbFirst<Record<string, unknown>>(
        db,
        `SELECT * FROM launches
         WHERE symbol = ? COLLATE NOCASE OR name LIKE ?
         ORDER BY COALESCE(ath_fdv_usd, final_fdv_usd, 0) DESC, launched_at DESC
         LIMIT 1`,
        [cleanSym, `%${cleanSym}%`],
      )
    }
  }

  if (!launchRow) {
    throw new Error(
      `Could not find or import a token for "${q}". Paste a full Solana/0x CA or an indexed $TICKER.`,
    )
  }

  let launch = mapLaunch(launchRow)

  // If launch has no story yet, attempt a live story fetch from DexScreener + fxtwitter
  if (!launch.description && (!launch.socials || launch.socials.length === 0)) {
    try {
      const filled = await fillLaunchStories([{ address: launch.address }])
      const story = filled.get(launch.address.toLowerCase())
      if (story && (story.description || story.socials.length > 0)) {
        launch = {
          ...launch,
          description: story.description,
          socials: story.socials,
        }
        if (db) {
          await dbRun(
            db,
            `UPDATE launches SET description = ?, socials = ? WHERE id = ?`,
            [story.description, toJson(story.socials), launch.id],
          )
        }
      }
    } catch {
      /* ignore live fetch errors */
    }
  }

  const status = linkedStatus(launch)
  const storyText =
    cleanCoinStoryText(launch) ||
    status?.text ||
    launch.description?.trim() ||
    null
  const storyFrom: 'status' | 'profile' | null = status
    ? 'status'
    : launch.description
      ? 'profile'
      : null
  const socialUrl =
    status?.url ??
    launch.socials?.find((s) => s.url.startsWith('http'))?.url ??
    null

  const attachedNarratives: MemecoinNarrativeSummary[] = []
  const candidateNarratives: MemecoinNarrativeSummary[] = []

  if (db) {
    const attachedRows = await dbAll<Record<string, unknown>>(
      db,
      `SELECT n.*, nl.pinned
       FROM narrative_launches nl
       JOIN narratives n ON n.id = nl.narrative_id
       WHERE nl.launch_id = ?
       ORDER BY nl.pinned DESC, COALESCE(n.r0, 0) DESC`,
      [launch.id],
    )
    for (const r of attachedRows) {
      const n = mapNarrative(r)
      const fit = evaluateMemeFit({
        title: n.title,
        body: n.thesis,
        loreType: n.lore_type,
        coinHook: n.coin_hook,
      })
      attachedNarratives.push({
        id: n.id,
        title: n.title,
        thesis: n.thesis,
        coin_hook: n.coin_hook ?? null,
        r0: n.r0,
        v_abn: n.v_abn,
        s_conv: n.s_conv,
        stage: n.stage,
        sentiment_band: n.sentiment_band,
        memeFitLabel: fit.label,
        memeFitKind: fit.kind,
        pinned: Boolean(r.pinned),
      })
    }

    const recentNarratives = (
      await dbAll<Record<string, unknown>>(
        db,
        `SELECT * FROM narratives
         WHERE category != 'sports'
         ORDER BY updated_at DESC
         LIMIT 150`,
      )
    ).map(mapNarrative)

    const attachedIds = new Set(attachedNarratives.map((a) => a.id))
    const ctx = contextFromBrain(await getMatchBrain())

    const scoredCandidates: Array<{
      n: ReturnType<typeof mapNarrative>
      score: number
    }> = []
    for (const n of recentNarratives) {
      if (attachedIds.has(n.id)) continue
      const m = scoreLaunchAgainstNarrative(
        launch,
        {
          title: n.title,
          thesis: n.thesis,
          coinHook: n.coin_hook,
          bodies: [n.thesis],
        },
        ctx,
        storyText ? 0.72 : undefined,
      )
      if (m.score >= 14) {
        scoredCandidates.push({ n, score: m.score })
      }
    }
    scoredCandidates.sort(
      (a, b) => b.score - a.score || (b.n.r0 ?? 0) - (a.n.r0 ?? 0),
    )
    for (const item of scoredCandidates.slice(0, 4)) {
      const fit = evaluateMemeFit({
        title: item.n.title,
        body: item.n.thesis,
        loreType: item.n.lore_type,
        coinHook: item.n.coin_hook,
      })
      candidateNarratives.push({
        id: item.n.id,
        title: item.n.title,
        thesis: item.n.thesis,
        coin_hook: item.n.coin_hook ?? null,
        r0: item.n.r0,
        v_abn: item.n.v_abn,
        s_conv: item.n.s_conv,
        stage: item.n.stage,
        sentiment_band: item.n.sentiment_band,
        memeFitLabel: fit.label,
        memeFitKind: fit.kind,
        matchScore: item.score,
      })
    }
  }

  const fitHeuristic = evaluateMemeFit({
    title: `${launch.name} $${launch.symbol}`,
    body: storyText ?? '',
    coinHook: `$${launch.symbol}`,
  })

  let analysis: MemecoinAnalysisResult['analysis'] = {
    archetype:
      fitHeuristic.id === 'animal_mascot'
        ? 'Named Animal / Mascot'
        : fitHeuristic.id === 'absurd_viral'
          ? 'Viral News Stunt'
          : storyText
            ? 'Story-Backed Trench Mint'
            : 'Undescribed Ticker Shell',
    memeFitScore: storyText
      ? fitHeuristic.kind === 'high'
        ? 86
        : fitHeuristic.kind === 'low'
          ? 35
          : 72
      : 40,
    verdict: storyText
      ? `$${launch.symbol} (${launch.name}) carries an explicit X/token story ("${storyText.slice(0, 120)}…") that gives trenchers a concrete hook.`
      : `$${launch.symbol} (${launch.name}) has no indexed X status or story description yet — relies purely on ticker/name recognition.`,
    strengths: [
      launch.symbol.length <= 6
        ? `Punchy ticker ($${launch.symbol})`
        : `Distinctive token name (${launch.name})`,
      ...(storyText
        ? [`Has ${storyFrom === 'status' ? 'linked X post' : 'profile story'} lore`]
        : []),
      ...(launch.ath_fdv_usd && launch.ath_fdv_usd >= 100_000
        ? [`Proven trench traction (ATH FDV $${Math.round(launch.ath_fdv_usd).toLocaleString()})`]
        : []),
    ],
    weaknesses: [
      ...(!storyText ? ['Missing X status / description story text'] : []),
      ...(attachedNarratives.length === 0
        ? ['No narrative currently attached on the board']
        : []),
    ],
    narrativeConnection: attachedNarratives[0]
      ? `Attached to "${attachedNarratives[0].title}" (R₀ ${attachedNarratives[0].r0?.toFixed(2) ?? '—'}, ${attachedNarratives[0].stage}).`
      : candidateNarratives[0]
        ? `Not linked yet, but closest board narrative is "${candidateNarratives[0].title}".`
        : 'No matching narrative is on the board yet — this coin is driven by X-native lore not yet echoed in RSS/YouTube feeds.',
    suggestedPhrase:
      attachedNarratives[0]?.title.slice(0, 80) ||
      candidateNarratives[0]?.title.slice(0, 80) ||
      (storyText ? storyText.slice(0, 80) : launch.name),
    suggestedRationale: `Bind $${launch.symbol} (${launch.name}) when lore covers ${
      attachedNarratives[0]?.title.slice(0, 60) ||
      (storyText ? storyText.slice(0, 60) : launch.name)
    }.`,
  }

  if (getGeminiKey()) {
    try {
      analysis = await geminiAnalyzeMemecoin({
        symbol: launch.symbol,
        name: launch.name,
        address: launch.address,
        venue: launch.venue,
        chain: launch.chain,
        storyText,
        fdvUsd: launch.final_fdv_usd ?? launch.final_mcap_usd,
        athFdvUsd: launch.ath_fdv_usd,
        attachedNarratives: attachedNarratives.map((n) => ({
          id: n.id,
          title: n.title,
          thesis: n.thesis,
          r0: n.r0,
          stage: n.stage,
        })),
        candidateNarratives: candidateNarratives.map((n) => ({
          id: n.id,
          title: n.title,
          thesis: n.thesis,
          r0: n.r0,
          score: n.matchScore ?? 0,
        })),
      })
    } catch (err) {
      console.error('[match] geminiAnalyzeMemecoin fallback', err)
    }
  }

  return {
    launch: {
      id: launch.id,
      symbol: launch.symbol,
      name: launch.name,
      address: launch.address,
      venue: launch.venue,
      chain: launch.chain,
      launched_at: launch.launched_at,
      lifecycle_stage: launch.lifecycle_stage,
      fdv_usd: launch.final_fdv_usd ?? launch.final_mcap_usd,
      ath_fdv_usd: launch.ath_fdv_usd,
      description: launch.description,
      storyText,
      storyFrom,
      socialUrl,
    },
    attachedNarratives,
    candidateNarratives,
    analysis,
  }
}
