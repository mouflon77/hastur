/**
 * Google Gemini client for lore ↔ coin matching.
 * Set GEMINI_API_KEY (from AI Studio). Optional GEMINI_MODEL.
 *
 * Docs: https://ai.google.dev/gemini-api/docs/api-key
 * Billing: https://ai.google.dev/gemini-api/docs/billing
 */

export function getGeminiKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || null
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite'
}

export type GeminiStatus = {
  keyPresent: boolean
  model: string
  ok: boolean
  note: string
}

export async function pingGemini(): Promise<GeminiStatus> {
  const key = getGeminiKey()
  const model = getGeminiModel()
  if (!key) {
    return {
      keyPresent: false,
      model,
      ok: false,
      note: 'GEMINI_API_KEY missing — create a key in Google AI Studio and enable billing.',
    }
  }
  try {
    const text = await geminiGenerate(
      'Reply with exactly the JSON object {"ok":true} and nothing else.',
      { temperature: 0, maxOutputTokens: 128 },
    )
    const ok = /"ok"\s*:\s*true/.test(text)
    return {
      keyPresent: true,
      model,
      ok,
      note: ok ? 'Gemini reachable' : `Unexpected reply: ${text.slice(0, 120)}`,
    }
  } catch (e) {
    return {
      keyPresent: true,
      model,
      ok: false,
      note: e instanceof Error ? e.message : 'Gemini request failed',
    }
  }
}

export async function geminiGenerate(
  prompt: string,
  opts?: {
    temperature?: number
    maxOutputTokens?: number
    json?: boolean
    systemInstruction?: string
  },
): Promise<string> {
  const key = getGeminiKey()
  if (!key) throw new Error('GEMINI_API_KEY is not set')

  const model = getGeminiModel()
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      ...(opts?.systemInstruction
        ? {
            systemInstruction: {
              parts: [{ text: opts.systemInstruction }],
            },
          }
        : {}),
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: opts?.temperature ?? 0.2,
        maxOutputTokens: opts?.maxOutputTokens ?? 1024,
        // Match calls are short JSON. Thinking tokens are billed as output.
        thinkingConfig: { thinkingLevel: 'minimal' },
        ...(opts?.json !== false
          ? { responseMimeType: 'application/json' }
          : {}),
      },
    }),
    signal: AbortSignal.timeout(45000),
  })

  const json = (await res.json()) as {
    error?: { message?: string; status?: string }
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> }
      finishReason?: string
    }>
  }

  if (!res.ok || json.error) {
    throw new Error(
      json.error?.message || `Gemini HTTP ${res.status} (${json.error?.status ?? 'error'})`,
    )
  }

  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? ''
  if (!text.trim()) {
    throw new Error(
      `Gemini empty response (${json.candidates?.[0]?.finishReason ?? 'no candidates'})`,
    )
  }
  return text.trim()
}

export type GeminiCoinCandidate = {
  address: string
  symbol: string
  name: string
  venue: string
  /** Description, social post, or bio from the token itself. */
  story?: string | null
  /** status is the linked X post. profile is an account bio. */
  storyFrom?: 'status' | 'profile' | null
  /** Cosine of this coin's story against the post. Described coins already cleared 0.68. */
  cosine?: number | null
}

export type GeminiMatchPick = {
  address: string
  symbol: string
  score: number
  reason: string
}

/**
 * Ask Gemini which coins (if any) match this lore, using the Settings brief + examples.
 */
export async function geminiPickMatches(input: {
  brief: string
  rulesBlock: string
  loreTitle: string
  loreThesis: string
  loreBodies?: string[]
  coinHook: string | null
  examples: Array<{
    label: string
    lore_text: string
    coin_symbol: string
    coin_name: string
    note: string | null
    understanding?: string | null
  }>
  candidates: GeminiCoinCandidate[]
}): Promise<GeminiMatchPick[]> {
  if (!input.candidates.length) return []

  const { CORE_MATCH_SYSTEM_INSTRUCTION } = await import(
    '#/modules/index/matchBrief'
  )

  const exampleBlock = input.examples
    .slice(0, 12)
    .map((e) => {
      const bits = [
        `${e.label.toUpperCase()}: lore=${JSON.stringify(e.lore_text.slice(0, 180))}`,
        `coin=$${e.coin_symbol} ${e.coin_name}`,
      ]
      if (e.understanding) bits.push(`understand=${JSON.stringify(e.understanding)}`)
      if (e.note) bits.push(`note=${e.note}`)
      return `- ${bits.join(' ')}`
    })
    .join('\n')
  const coinBlock = input.candidates
    .slice(0, 40)
    .map(
      (c) =>
        `- ${c.address} | $${c.symbol} | ${c.name} | ${c.venue}${
          c.cosine != null ? ` | cosine=${c.cosine.toFixed(2)}` : ''
        }${c.storyFrom ? ` | storyFrom=${c.storyFrom}` : ''}${
          c.story ? ` | story=${JSON.stringify(c.story.slice(0, 600))}` : ''
        }`,
    )
    .join('\n')
  const bodiesBlock = (input.loreBodies ?? [])
    .map((b) => b.trim())
    .filter((b) => b.length > 0 && b !== input.loreTitle.trim())
    .slice(0, 6)
    .map((b) => `- ${b.slice(0, 320)}`)
    .join('\n')

  const prompt = `## Operator notes
${input.brief || '(none)'}

## Additional Learning rules (human-curated)
${input.rulesBlock || '(none yet)'}

## Learned examples
${exampleBlock || '(none yet)'}

## Lore
title: ${input.loreTitle}
thesis: ${input.loreThesis}
coin_hook: ${input.coinHook ?? '(none)'}
posts:
${bodiesBlock || '(title only)'}

## Candidate coins (ONLY pick from this list)
${coinBlock}

## Task
Return JSON only:
{
  "matches": [
    { "address": "<exact address from list>", "symbol": "<SYMBOL>", "score": <0-100>, "reason": "<short>" }
  ]
}

- Candidates already cleared a cosine floor of 0.68 on their X/token story. Do not add anyone else. Do not change cosine.
- Return 0–3 matches. Return {"matches": []} whenever no candidate coin was explicitly created for this exact event/story (most stories have 0 matches).
- Compare each candidate's story= (the coin's X post or profile story) directly against the Lore title/thesis/posts. They MUST describe the EXACT SAME specific event or viral subject.
- Reject (do not include) any coin that only shares a company name ($APPLE vs Apple Inc. news), a common English word ($JOB vs job articles, $BAN vs ban articles), or a person/country name ($TRUMP, $MUSK, $RUSSIA) when the coin's story= is about a different meme or topic.
- score >= 75 only when a trencher reading both the Lore and the coin's X story= would agree this coin was launched specifically for this exact story.
- address MUST be copied exactly from the candidate list.`

  const raw = await geminiGenerate(prompt, {
    temperature: 0.1,
    maxOutputTokens: 800,
    json: true,
    systemInstruction: CORE_MATCH_SYSTEM_INSTRUCTION,
  })

  let parsed: { matches?: unknown }
  try {
    parsed = JSON.parse(raw) as { matches?: unknown }
  } catch {
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) return []
    parsed = JSON.parse(m[0]) as { matches?: unknown }
  }

  const allowed = new Map(
    input.candidates.map((c) => [c.address.toLowerCase(), c]),
  )
  const rows = Array.isArray(parsed.matches) ? parsed.matches : []
  const out: GeminiMatchPick[] = []

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const address = String(r.address ?? '')
    const hit = allowed.get(address.toLowerCase())
    if (!hit) continue
    const score = Math.max(0, Math.min(100, Number(r.score) || 0))
    const reason = String(r.reason ?? 'gemini').slice(0, 200)
    out.push({
      address: hit.address,
      symbol: hit.symbol,
      score,
      reason: `gemini: ${reason}`,
    })
  }

  return out.sort((a, b) => b.score - a.score).slice(0, 3)
}

export type TeachDraftResult = {
  /** One sentence of how the matcher should understand this lore↔coin link. */
  understanding: string
  /** Machine lines to append to the match brief (ALIAS / BLOCK). */
  directives: string[]
}

/**
 * Draft a short admin broadcast (in-app notice + optional email) from notes.
 */
export async function geminiDraftBroadcast(input: {
  notes: string
  title?: string
  body?: string
}): Promise<{ title: string; body: string }> {
  const notes = input.notes.trim()
  if (!notes) throw new Error('Add a few notes for the AI to work from.')

  const prompt = `You write product messages for Hastur (memecoin lore / pulse product).

## Operator notes
${notes}

## Existing draft title (may be empty)
${input.title?.trim() || '(none)'}

## Existing draft body (may be empty)
${input.body?.trim() || '(none)'}

## Task
Return JSON only:
{
  "title": "<short title>",
  "body": "<message body>"
}

Rules:
- Title: ≤100 characters. Clear, specific, no emoji spam.
- Body: 1–4 short paragraphs or tight sentences. Plain text only. No markdown headings.
- Keep the operator's facts and intent. Do not invent features, dates, or metrics.
- Tone: direct, calm, product-native. No hype, no "we're excited to announce".
- Body max ~1800 characters.`

  const raw = await geminiGenerate(prompt, {
    temperature: 0.4,
    maxOutputTokens: 800,
    json: true,
  })

  let parsed: { title?: unknown; body?: unknown }
  try {
    parsed = JSON.parse(raw) as { title?: unknown; body?: unknown }
  } catch {
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) throw new Error('Gemini broadcast draft was not valid JSON')
    parsed = JSON.parse(m[0]) as { title?: unknown; body?: unknown }
  }

  const title = String(parsed.title ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  const body = String(parsed.body ?? '')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, 2000)

  if (!title || !body) {
    throw new Error('Gemini returned an empty title or message')
  }
  return { title, body }
}

/**
 * Draft an approval-ready understanding line + ALIAS/BLOCK directives from
 * operator lore, coin CAs, and notes.
 */
export async function geminiDraftTeachLine(input: {
  label: 'good' | 'bad'
  lore: string
  notes: string
  coins: Array<{
    symbol: string
    name: string
    address: string | null
  }>
}): Promise<TeachDraftResult> {
  const coinBlock = input.coins
    .map(
      (c, i) =>
        `${i + 1}. $${c.symbol} | ${c.name || '(no name)'}${c.address ? ` | CA ${c.address}` : ''}`,
    )
    .join('\n')

  const prompt = `You help train Hastur's lore↔coin matcher (X/news lore → pump.fun/Pons mints).

Operator is teaching a ${input.label.toUpperCase()} example.

## Lore
${input.lore}

## Coins to relate
${coinBlock}

## Operator notes (why this is a ${input.label} match)
${input.notes || '(none)'}

## Task
Return JSON only:
{
  "understanding": "<ONE clear sentence: how the matcher should relate this lore to these coin(s)>",
  "directives": ["ALIAS <lore phrase> => <SYMBOL>", "..."]
}

Rules:
- understanding: one sentence, concrete, no fluff. Mention the species/event AND the ticker(s) when relevant.
- For GOOD: emit 1–3 ALIAS lines. Prefer distinctive lore phrases (scientific name, event nouns) → ticker. Format exactly: ALIAS phrase => SYMBOL
- For BAD: emit BLOCK SYMBOL lines for each coin (format: BLOCK SYMBOL). understanding should say why NOT to link.
- SYMBOL must match a coin above (uppercase, no $).
- Do not invent tickers. Keep phrases short (2–6 words).`

  const raw = await geminiGenerate(prompt, {
    temperature: 0.25,
    maxOutputTokens: 500,
    json: true,
  })

  let parsed: { understanding?: unknown; directives?: unknown }
  try {
    parsed = JSON.parse(raw) as { understanding?: unknown; directives?: unknown }
  } catch {
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) throw new Error('Gemini teach draft was not valid JSON')
    parsed = JSON.parse(m[0]) as { understanding?: unknown; directives?: unknown }
  }

  const understanding = String(parsed.understanding ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280)

  if (!understanding) throw new Error('Gemini returned an empty understanding line')

  const allowed = new Set(
    input.coins.map((c) => c.symbol.replace(/^\$/, '').toUpperCase()),
  )
  const directives: string[] = []
  const rows = Array.isArray(parsed.directives) ? parsed.directives : []
  for (const row of rows) {
    const line = String(row ?? '').trim()
    if (!line) continue
    const alias = line.match(/^ALIAS\s+(.+?)\s*=>\s*\$?([A-Za-z0-9]{2,16})\s*$/i)
    if (alias && input.label === 'good') {
      const sym = alias[2]!.toUpperCase()
      if (!allowed.has(sym)) continue
      directives.push(`ALIAS ${alias[1]!.trim()} => ${sym}`)
      continue
    }
    const block = line.match(/^BLOCK\s+\$?([A-Za-z0-9]{2,16})\s*$/i)
    if (block && input.label === 'bad') {
      const sym = block[1]!.toUpperCase()
      if (!allowed.has(sym)) continue
      directives.push(`BLOCK ${sym}`)
    }
  }

  // Fallback directives if Gemini skipped them
  if (!directives.length && input.coins.length) {
    if (input.label === 'good') {
      const phrase = input.lore
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4)
        .slice(0, 3)
        .join(' ')
        .toLowerCase()
      if (phrase) {
        directives.push(
          `ALIAS ${phrase} => ${input.coins[0]!.symbol.replace(/^\$/, '').toUpperCase()}`,
        )
      }
    } else {
      for (const c of input.coins) {
        directives.push(`BLOCK ${c.symbol.replace(/^\$/, '').toUpperCase()}`)
      }
    }
  }

  return { understanding, directives: directives.slice(0, 6) }
}

export type GeminiMemecoinAnalysis = {
  archetype: string
  memeFitScore: number
  verdict: string
  strengths: string[]
  weaknesses: string[]
  narrativeConnection: string
  suggestedPhrase: string
  suggestedRationale: string
}

/**
 * Analyze a memecoin's DNA (ticker, name, X story, FDV) and how it relates
 * to any attached or candidate narrative in Hastur.
 */
export async function geminiAnalyzeMemecoin(input: {
  symbol: string
  name: string
  address: string
  venue: string
  chain: string
  storyText: string | null
  fdvUsd: number | null
  athFdvUsd: number | null
  attachedNarratives: Array<{
    id: string
    title: string
    thesis: string
    r0: number | null
    stage: string
  }>
  candidateNarratives: Array<{
    id: string
    title: string
    thesis: string
    r0: number | null
    score: number
  }>
}): Promise<GeminiMemecoinAnalysis> {
  const attachedBlock = input.attachedNarratives.length
    ? input.attachedNarratives
        .map(
          (n) =>
            `- [ATTACHED] "${n.title}" | stage=${n.stage} | R0=${n.r0 != null ? n.r0.toFixed(2) : 'unscored'} | thesis=${n.thesis}`,
        )
        .join('\n')
    : '(none currently attached)'

  const candidateBlock = input.candidateNarratives.length
    ? input.candidateNarratives
        .slice(0, 5)
        .map(
          (n) =>
            `- [CANDIDATE score=${n.score}] "${n.title}" | R0=${n.r0 != null ? n.r0.toFixed(2) : 'unscored'} | thesis=${n.thesis}`,
        )
        .join('\n')
    : '(no close narrative candidates on the board yet)'

  const prompt = `You are Hastur's Memecoin DNA & Narrative Analyst.
An operator dropped a token into Match Lab to inspect what makes it a strong (or weak) memecoin and how its lore maps to narratives on the board.

## Token
- Symbol: $${input.symbol}
- Name: ${input.name}
- CA: ${input.address} (${input.venue} / ${input.chain})
- Current FDV: ${input.fdvUsd ? `$${Math.round(input.fdvUsd).toLocaleString()}` : 'unknown'}
- ATH FDV: ${input.athFdvUsd ? `$${Math.round(input.athFdvUsd).toLocaleString()}` : 'unknown'}
- X / Token Story: ${input.storyText ? JSON.stringify(input.storyText.slice(0, 800)) : '(no X status or description indexed)'}

## Attached Narratives in DB
${attachedBlock}

## Closest Candidate Narratives in DB
${candidateBlock}

## Task
Return JSON only:
{
  "archetype": "<short archetype label, e.g. 'Named Zoo Animal / Mascot', 'Viral News Stunt', 'Quote / Cultural Hook', 'CT / Elon Meta', 'Generic Shell'>",
  "memeFitScore": <0-100>,
  "verdict": "<1-2 punchy sentences explaining why this token works or fails as a trench memecoin>",
  "strengths": ["<strength 1>", "<strength 2>"],
  "weaknesses": ["<risk or weakness 1>"],
  "narrativeConnection": "<1-2 sentences explaining how this coin connects to the attached/candidate narrative, or why the board doesn't have its narrative yet>",
  "suggestedPhrase": "<2-6 word distinctive lore phrase to bind this coin in Match Lab>",
  "suggestedRationale": "<1 sentence explaining why this lore phrase maps to $${input.symbol}>"
}`

  const raw = await geminiGenerate(prompt, {
    temperature: 0.2,
    maxOutputTokens: 700,
    json: true,
  })

  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>
  } catch {
    const m = raw.match(/\{[\s\S]*\}/)
    if (!m) throw new Error('Gemini memecoin analysis was not valid JSON')
    parsed = JSON.parse(m[0]) as Record<string, unknown>
  }

  const strengths = Array.isArray(parsed.strengths)
    ? parsed.strengths.map((s) => String(s).trim()).filter(Boolean).slice(0, 4)
    : []
  const weaknesses = Array.isArray(parsed.weaknesses)
    ? parsed.weaknesses.map((s) => String(s).trim()).filter(Boolean).slice(0, 3)
    : []

  return {
    archetype: String(parsed.archetype ?? 'Trench Lore').slice(0, 80),
    memeFitScore: Math.max(
      0,
      Math.min(100, Math.round(Number(parsed.memeFitScore) || 65)),
    ),
    verdict: String(parsed.verdict ?? '').slice(0, 360),
    strengths,
    weaknesses,
    narrativeConnection: String(parsed.narrativeConnection ?? '').slice(0, 360),
    suggestedPhrase: String(parsed.suggestedPhrase ?? input.name)
      .trim()
      .slice(0, 120),
    suggestedRationale: String(
      parsed.suggestedRationale ??
        `Taught from Match Lab analyzer for $${input.symbol} (${input.name}).`,
    )
      .trim()
      .slice(0, 280),
  }
}

export const EMBED_MODEL = 'gemini-embedding-001'
const EMBED_DIM = 256

/** Dense vectors for semantic convergence. One batch, capped by the caller. */
export async function geminiEmbedBatch(texts: string[]): Promise<number[][]> {
  const key = getGeminiKey()
  if (!key) throw new Error('GEMINI_API_KEY is not set')
  if (!texts.length) return []

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
    },
    body: JSON.stringify({
      requests: texts.map((text) => ({
        model: `models/${EMBED_MODEL}`,
        content: { parts: [{ text: text.slice(0, 2000) }] },
        outputDimensionality: EMBED_DIM,
      })),
    }),
    signal: AbortSignal.timeout(20000),
  })

  const json = (await res.json()) as {
    error?: { message?: string }
    embeddings?: Array<{ values?: number[] }>
  }
  if (!res.ok || json.error) {
    throw new Error(json.error?.message || `Gemini embed HTTP ${res.status}`)
  }
  const vectors = (json.embeddings ?? []).map((e) => e.values ?? [])
  if (vectors.length !== texts.length || vectors.some((v) => v.length < 8)) {
    throw new Error('Gemini embed returned an unexpected vector batch')
  }
  return vectors
}
