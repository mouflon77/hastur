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
  /** Cosine of this coin's story against the post. Already passed the 0.62 floor, or null when the post names the coin. */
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
          c.story ? ` | story=${JSON.stringify(c.story.slice(0, 180))}` : ''
        }`,
    )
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

## Candidate coins (ONLY pick from this list)
${coinBlock}

## Task
Return JSON only:
{
  "matches": [
    { "address": "<exact address from list>", "symbol": "<SYMBOL>", "score": <0-100>, "reason": "<short>" }
  ]
}

- These candidates already passed a cosine floor of 0.62, or the post names the coin. Do not add anyone else. Do not change cosine.
- Return 0–3 matches. Empty matches[] when the coin is a different situation from the lore.
- storyFrom=status means story= is the X post the coin links. A shared name is not a match. The situation in that post has to be this lore.
- storyFrom=profile is only an account bio. A shared word like viral, news, or coin is not a match.
- score >= 60 only when a trencher would agree this coin IS that story.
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
