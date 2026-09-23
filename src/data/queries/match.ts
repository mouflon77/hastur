import { getSupabase } from '#/data/server'
import {
  memoryAddMatchExample,
  memoryDeleteMatchExample,
  memoryGetMatchBrain,
  memoryListLaunches,
  memoryUpdateMatchBrain,
} from '#/data/memory'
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
  const sb = getSupabase()
  if (!sb) return memoryGetMatchBrain()

  const [{ data: brain }, { data: examples }] = await Promise.all([
    sb.from('match_brain').select('*').eq('id', 1).maybeSingle(),
    sb
      .from('match_examples')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  if (!brain) {
    await sb.from('match_brain').upsert({
      id: 1,
      prompt: DEFAULT_MATCH_PROMPT,
      min_score: 18,
      use_gemini: true,
      updated_at: new Date().toISOString(),
    })
    return {
      prompt: DEFAULT_MATCH_PROMPT,
      min_score: 18,
      use_gemini: true,
      examples: normalizeExamples(examples),
      updated_at: new Date().toISOString(),
    }
  }

  return {
    prompt: (brain.prompt as string) || DEFAULT_MATCH_PROMPT,
    min_score: Number(brain.min_score) || 18,
    use_gemini: brain.use_gemini !== false,
    examples: normalizeExamples(examples),
    updated_at: (brain.updated_at as string) ?? new Date().toISOString(),
  }
}

function normalizeExamples(rows: unknown): MatchExample[] {
  if (!Array.isArray(rows)) return []
  return rows.map((raw) => {
    const r = raw as Record<string, unknown>
    return {
      id: String(r.id),
      label: (r.label === 'bad' ? 'bad' : 'good') as MatchExampleLabel,
      lore_text: String(r.lore_text ?? ''),
      coin_symbol: String(r.coin_symbol ?? ''),
      coin_name: String(r.coin_name ?? ''),
      coin_address: (r.coin_address as string | null) ?? null,
      understanding: (r.understanding as string | null) ?? null,
      note: (r.note as string | null) ?? null,
      created_at: String(r.created_at ?? new Date().toISOString()),
    }
  })
}

export async function updateMatchBrain(patch: {
  prompt?: string
  min_score?: number
  use_gemini?: boolean
}): Promise<MatchBrain> {
  const sb = getSupabase()
  if (!sb) {
    const brain = memoryUpdateMatchBrain(patch)
    setMatchContext(contextFromBrain(brain))
    return brain
  }

  const current = await getMatchBrain()
  const next = {
    prompt: patch.prompt ?? current.prompt,
    min_score: patch.min_score ?? current.min_score,
    use_gemini: patch.use_gemini ?? current.use_gemini,
    updated_at: new Date().toISOString(),
  }
  await sb.from('match_brain').upsert({ id: 1, ...next })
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
  const sb = getSupabase()
  if (!sb) {
    const row = memoryAddMatchExample(input)
    setMatchContext(contextFromBrain(memoryGetMatchBrain()))
    return row
  }

  const { data, error } = await sb
    .from('match_examples')
    .insert({
      label: input.label,
      lore_text: input.lore_text.trim(),
      coin_symbol: input.coin_symbol.trim().replace(/^\$/, '').toUpperCase(),
      coin_name: (input.coin_name ?? '').trim(),
      coin_address: input.coin_address?.trim() || null,
      understanding: input.understanding?.trim() || null,
      note: input.note?.trim() || null,
    })
    .select('*')
    .single()
  if (error || !data) throw new Error(error?.message ?? 'Failed to add example')
  setMatchContext(contextFromBrain(await getMatchBrain()))
  return data as MatchExample
}

export async function deleteMatchExample(exampleId: string): Promise<void> {
  const sb = getSupabase()
  if (!sb) {
    memoryDeleteMatchExample(exampleId)
    setMatchContext(contextFromBrain(memoryGetMatchBrain()))
    return
  }
  await sb.from('match_examples').delete().eq('id', exampleId)
  setMatchContext(contextFromBrain(await getMatchBrain()))
}

/** Load Settings brain into process-local matcher context. */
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

/** Live probe: score all coins against one lore card (or freeform text). */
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

  const sb = getSupabase()
  const launches = sb
    ? ((
        await sb.from('launches').select('*').order('launched_at', {
          ascending: false,
        }).limit(80)
      ).data ?? [])
    : memoryListLaunches()

  const real = (launches as import('#/data/types').Launch[]).filter(
    (l) => !isDemoLaunch(l),
  )

  const matches = await matchLaunchesToNarrativeSmart(real, matchInput, {
    minScore: 1, // show near-misses in the lab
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

  const sb = getSupabase()
  const launches = sb
    ? ((
        await sb
          .from('launches')
          .select('id, symbol, name, venue, address')
          .order('launched_at', { ascending: false })
          .limit(120)
      ).data ?? [])
    : memoryListLaunches()

  return {
    narratives: pulse.slice(0, 40).map((n) => ({
      id: n.id,
      title: n.title,
      coin_hook: n.coin_hook ?? null,
    })),
    coins: (launches as Array<{
      id: string
      symbol: string
      name: string
      venue: string
      address: string
    }>)
      .filter((l) => !isDemoLaunch(l))
      .map((l) => ({
        id: l.id,
        symbol: l.symbol,
        name: l.name,
        venue: l.venue,
        address: l.address,
      })),
  }
}

export type TeachCoinInput = {
  symbol: string
  name?: string
  address?: string | null
}

/** Resolve a CA / ticker / name against indexed launches. */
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
  // Prefer Solana when ticker is ambiguous (most lore↔mint teaching is pump.fun)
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

/** Save taught coins + approved understanding; optionally append ALIAS/BLOCK lines. */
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