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
  memoryListLaunches,
  memoryUpdateMatchBrain,
} from '#/data/memory'
import { mapLaunch, mapMatchExample } from '#/data/rows'
import type { MatchBrain, MatchExample, MatchExampleLabel } from '#/data/types'
import { DEFAULT_MATCH_PROMPT } from '#/modules/index/matchBrief'
import {
  contextFromBrain,
  matchLaunchesToNarrativeSmart,
  setMatchContext,
  type NarrativeMatchInput,
} from '#/modules/index/match'
import { isDemoLaunch } from '#/modules/index/demoLaunch'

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
      updated_at,
    }
  }

  return {
    prompt: String(brain.prompt || DEFAULT_MATCH_PROMPT),
    min_score: Number(brain.min_score) || 18,
    use_gemini: asBool(brain.use_gemini) || brain.use_gemini == null,
    examples,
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

export type MatchProbeResult = {
  narrativeId: string
  narrativeTitle: string
  matches: Array<{
    launchId: string
    symbol: string
    name: string
    venue: string
    address: string
    score: number
    reasons: string[]
  }>
}

export async function probeMatch(input: {
  narrativeId?: string
  loreText?: string
  coinHook?: string
}): Promise<MatchProbeResult> {
  await hydrateMatchContext()
  const brain = await getMatchBrain()

  let narrativeTitle = 'Custom lore'
  let matchInput: NarrativeMatchInput

  if (input.narrativeId) {
    const { getPulseBoard } = await import('#/data/queries/pulse')
    const pulse = await getPulseBoard()
    const n = pulse.find((x) => x.id === input.narrativeId)
    if (!n) throw new Error('Narrative not found')
    narrativeTitle = n.title
    matchInput = {
      title: n.title,
      thesis: n.thesis,
      coinHook: n.coin_hook,
      entities: [],
      bodies: [n.thesis],
    }
  } else {
    const text = (input.loreText ?? '').trim()
    if (!text) throw new Error('Provide lore text or a narrative')
    narrativeTitle = text.slice(0, 72)
    matchInput = {
      title: text,
      thesis: text,
      coinHook: input.coinHook ?? null,
      entities: [],
      bodies: [text],
    }
  }

  const db = await getDb()
  const launches = db
    ? (
        await dbAll(
          db,
          `SELECT * FROM launches ORDER BY launched_at DESC LIMIT 80`,
        )
      ).map(mapLaunch)
    : memoryListLaunches()

  const real = launches.filter((l) => !isDemoLaunch(l))
  const matches = await matchLaunchesToNarrativeSmart(real, matchInput, {
    minScore: 1,
    limit: 12,
    ctx: contextFromBrain(brain),
  })

  return {
    narrativeId: input.narrativeId ?? 'custom',
    narrativeTitle,
    matches: matches.map((m) => ({
      launchId: m.launch.id,
      symbol: m.launch.symbol,
      name: m.launch.name,
      venue: m.launch.venue,
      address: m.launch.address,
      score: m.score,
      reasons: m.reasons,
    })),
  }
}

export async function listMatchLabOptions(): Promise<{
  narratives: Array<{ id: string; title: string; coin_hook: string | null }>
  coins: Array<{
    id: string
    symbol: string
    name: string
    venue: string
    address: string
  }>
}> {
  const { getPulseBoard } = await import('#/data/queries/pulse')
  const pulse = await getPulseBoard()

  const db = await getDb()
  const launches = db
    ? (
        await dbAll(
          db,
          `SELECT id, symbol, name, venue, address FROM launches
           ORDER BY launched_at DESC LIMIT 120`,
        )
      ).map((r) => ({
        id: String(r.id),
        symbol: String(r.symbol),
        name: String(r.name),
        venue: String(r.venue),
        address: String(r.address),
      }))
    : memoryListLaunches().map((l) => ({
        id: l.id,
        symbol: l.symbol,
        name: l.name,
        venue: l.venue,
        address: l.address,
      }))

  return {
    narratives: pulse.slice(0, 40).map((n) => ({
      id: n.id,
      title: n.title,
      coin_hook: n.coin_hook ?? null,
    })),
    coins: launches.filter((l) => !isDemoLaunch(l)),
  }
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

  if (input.appendDirectives !== false && input.directives?.length) {
    const brain = await getMatchBrain()
    const existing = new Set(
      brain.prompt
        .split(/\r?\n/)
        .map((l) => l.trim().toLowerCase())
        .filter(Boolean),
    )
    const toAdd = input.directives
      .map((d) => d.trim())
      .filter((d) => d && !existing.has(d.toLowerCase()))
    if (toAdd.length) {
      const section =
        input.label === 'good'
          ? `\n# Learned aliases (${new Date().toISOString().slice(0, 10)})\n${toAdd.join('\n')}\n`
          : `\n# Learned blocks (${new Date().toISOString().slice(0, 10)})\n${toAdd.join('\n')}\n`
      await updateMatchBrain({ prompt: `${brain.prompt.trimEnd()}\n${section}` })
    }
  }

  return getMatchBrain()
}
