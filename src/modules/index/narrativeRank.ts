import { dbAll, dbAllInChunks, dbRun, getDb, nowIso } from '#/data/db'
import type { Launch } from '#/data/types'
import { EMBED_MODEL, geminiEmbedBatch, getGeminiKey } from '#/modules/index/gemini'

/**
 * Cosine floor for a coin story against the post.
 * 0.68 keeps weak lore↔token affinity out of the verified pool.
 */
export const STORY_MATCH_THRESHOLD = 0.68

/** Described also-rans more than this below the top cosine are dropped. */
export const STORY_MATCH_MARGIN = 0.04

const EMBED_CAP = 32
const LOOKUP_CAP = 200
const EMBED_TEXT_CAP = 2800
const RANK_CANDIDATE_CAP = 150

const STORY_BOILERPLATE = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'your',
  'have',
  'been',
  'will',
  'just',
  'like',
  'into',
  'over',
  'more',
  'most',
  'some',
  'what',
  'when',
  'where',
  'which',
  'their',
  'there',
  'about',
  'after',
  'before',
  'other',
  'only',
  'also',
  'very',
  'here',
  'coin',
  'coins',
  'token',
  'tokens',
  'meme',
  'memes',
  'memecoin',
  'pump',
  'pumpfun',
  'pons',
  'solana',
  'sol',
  'crypto',
  'dex',
  'dexscreener',
  'mcap',
  'fdv',
  'launch',
  'launched',
  'official',
  'community',
  'telegram',
  'twitter',
  'website',
  'link',
  'contract',
  'address',
  'buy',
  'sell',
  'hold',
  'hodl',
  'moon',
])

export type StoryRank = {
  address: string
  cosine: number
}

export type NarrativeEmbedInput = {
  title: string
  thesis?: string | null
  coinHook?: string | null
  entities?: string[]
  bodies?: string[]
}

/** Rich post-side text for embeddings (thesis included; lexical scorer stays separate). */
export function narrativeEmbedText(input: NarrativeEmbedInput): string {
  const parts = [
    input.title,
    input.thesis ?? '',
    input.coinHook ?? '',
    ...(input.entities ?? []),
    ...(input.bodies ?? []),
  ]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  return parts.join('\n').slice(0, EMBED_TEXT_CAP)
}

/**
 * Extract the real story text from a coin's X status / description / bio.
 * Rejects empty text, contract-address-only bios, URL-only bios, or bios that
 * only repeat the coin's ticker/name without a real narrative (>= 3 meaningful words).
 */
export function cleanCoinStoryText(launch: Launch): string {
  const description = launch.description?.trim() || ''
  const socials = launch.socials ?? []
  const status = socials.find(
    (s) => s.kind === 'status' && (s.text?.trim().length ?? 0) > 0,
  )
  const profile = socials.find(
    (s) => s.kind === 'profile' && (s.text?.trim().length ?? 0) > 0,
  )
  const other = socials.find((s) => (s.text?.trim().length ?? 0) > 0)
  const statusText = status?.text?.trim() || ''
  const bioText = profile?.text?.trim() || other?.text?.trim() || ''

  const rawParts: string[] = []
  if (statusText) {
    rawParts.push(statusText)
    if (description && description !== statusText) rawParts.push(description)
  } else {
    if (description) rawParts.push(description)
    if (bioText && bioText !== description) rawParts.push(bioText)
  }

  const combined = rawParts.join(' | ').trim()
  if (!combined) return ''

  // Strip URLs, EVM hex addresses, Solana base58 mint addresses, and $TICKER tags
  const stripped = combined
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b0x[a-fA-F0-9]{20,64}\b/g, ' ')
    .replace(/\b[1-9A-HJ-NP-Za-km-z]{30,46}\b/g, ' ')
    .replace(/\$[A-Za-z0-9_]{1,20}/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .toLowerCase()

  const symLower = (launch.symbol ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const nameWords = new Set(
    (launch.name ?? '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2),
  )

  const meaningful = stripped
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        w !== symLower &&
        !nameWords.has(w) &&
        !STORY_BOILERPLATE.has(w) &&
        !/^\d+$/.test(w),
    )

  if (meaningful.length < 3) return ''
  return combined.slice(0, EMBED_TEXT_CAP)
}

/**
 * Token narrative for embeddings: ticker, name, and verified X status / description.
 * Returns '' for undescribed shells (or CA-only bios) so they follow the shell path.
 */
export function tokenNarrativeText(launch: Launch): string {
  const story = cleanCoinStoryText(launch)
  if (!story) return ''
  const parts: string[] = []
  const symbol = launch.symbol?.trim()
  if (symbol) parts.push(`$${symbol.replace(/^\$/, '')}`)
  const name = launch.name?.trim()
  if (name) parts.push(name)
  parts.push(story)
  return parts.join(' | ').slice(0, EMBED_TEXT_CAP)
}

export function launchHasTokenNarrative(launch: Launch): boolean {
  return cleanCoinStoryText(launch).length > 0
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let normA = 0
  let normB = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    dot += x * y
    normA += x * x
    normB += y * y
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

export async function textHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  )
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Embed token narratives that are not cached yet.
 * At most four new vectors per call so a chain tick stays small.
 */
export async function cacheLaunchStoryVectors(): Promise<number> {
  const db = await getDb()
  if (!db) return 0
  const rows = await dbAll(
    db,
    `SELECT * FROM launches
     WHERE (
       (description IS NOT NULL AND length(trim(description)) > 0)
       OR (socials IS NOT NULL AND length(trim(socials)) > 2)
       OR length(trim(symbol)) > 0
     )
     ORDER BY launched_at DESC
     LIMIT ?`,
    [LOOKUP_CAP],
  )
  const { mapLaunch } = await import('#/data/rows')
  const texts = rows
    .map((row) => tokenNarrativeText(mapLaunch(row)))
    .filter((text) => text.trim().length > 0)
  return embedMissing(texts, EMBED_CAP)
}

/** One batch for the posts about to be matched, so each story does not embed itself. */
export async function cacheSummaryVectors(texts: string[]): Promise<number> {
  return embedMissing(texts, 16)
}

async function embedMissing(texts: string[], cap: number): Promise<number> {
  if (!getGeminiKey()) return 0
  const db = await getDb()
  if (!db) return 0
  const unique = [
    ...new Set(texts.map((text) => text.trim()).filter((text) => text.length > 0)),
  ]
  if (!unique.length) return 0
  const hashed = await Promise.all(
    unique.map(async (text) => ({ text, hash: await textHash(text) })),
  )
  const have = await loadVectors(
    db,
    hashed.map((row) => row.hash),
  )
  const missing = hashed.filter((row) => !have.has(row.hash)).slice(0, cap)
  if (!missing.length) return 0
  try {
    const vectors = await geminiEmbedBatch(missing.map((row) => row.text))
    for (let i = 0; i < missing.length; i++) {
      const vector = vectors[i]
      if (!vector?.length) continue
      await saveVector(db, missing[i]!.hash, vector)
    }
    return missing.length
  } catch (err) {
    console.error('[match] story embed failed', err)
    return 0
  }
}

function extractDistinctiveWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STORY_BOILERPLATE.has(w)),
  )
}

/**
 * Pair a post summary with each cached coin story.
 * Pre-filters to at most RANK_CANDIDATE_CAP (150) launches so `loadVectors`
 * runs at most 2 D1 chunk queries and never hits Cloudflare's 50-subrequest limit.
 */
export async function rankCoinStories(
  summaryText: string,
  launches: Launch[],
  opts?: { threshold?: number },
): Promise<StoryRank[]> {
  const summary = summaryText.trim()
  const allWithStory = launches
    .map((launch) => ({ launch, text: tokenNarrativeText(launch) }))
    .filter((row) => row.text.length > 0)
  if (!summary || !allWithStory.length || !getGeminiKey()) return []

  const db = await getDb()
  if (!db) return []

  const summaryWords = extractDistinctiveWords(summary)
  const scoredCandidates = allWithStory.map((row) => {
    let overlap = 0
    if (summaryWords.size > 0) {
      const lower = `${row.launch.name} ${row.text}`.toLowerCase()
      for (const w of summaryWords) {
        if (lower.includes(w)) overlap += 1
      }
    }
    const launchedMs = Date.parse(row.launch.launched_at) || 0
    return { ...row, overlap, launchedMs }
  })

  // Prioritize launches whose X story shares words with the narrative, then newest launches.
  scoredCandidates.sort(
    (a, b) => b.overlap - a.overlap || b.launchedMs - a.launchedMs,
  )
  const withStory = scoredCandidates.slice(0, RANK_CANDIDATE_CAP)

  try {
    const summaryHash = await textHash(summary)
    const hashes = await Promise.all(
      withStory.map((row) => textHash(row.text)),
    )
    const cached = await loadVectors(db, [...new Set([summaryHash, ...hashes])])
    const missing = withStory
      .map((row, i) => ({ ...row, hash: hashes[i]! }))
      .filter((row) => !cached.has(row.hash))
      .slice(0, 24)
    if (missing.length) {
      const vectors = await geminiEmbedBatch(missing.map((row) => row.text))
      for (let i = 0; i < missing.length; i++) {
        const vector = vectors[i]
        if (!vector?.length) continue
        await saveVector(db, missing[i]!.hash, vector)
        cached.set(missing[i]!.hash, vector)
      }
    }
    if (!hashes.some((hash) => cached.has(hash))) return []
    let summaryVec = cached.get(summaryHash)
    if (!summaryVec) {
      const [vector] = await geminiEmbedBatch([summary])
      if (!vector?.length) return []
      await saveVector(db, summaryHash, vector)
      summaryVec = vector
    }

    const ranked: StoryRank[] = []
    for (let i = 0; i < withStory.length; i++) {
      const vector = cached.get(hashes[i]!)
      if (!vector) continue
      ranked.push({
        address: withStory[i]!.launch.address.toLowerCase(),
        cosine: cosineSimilarity(summaryVec, vector),
      })
    }
    ranked.sort((a, b) => b.cosine - a.cosine)
    const threshold = opts?.threshold
    if (threshold == null) return ranked
    return ranked.filter((row) => row.cosine >= threshold)
  } catch (err) {
    console.error('[match] story rank failed', err)
    return []
  }
}

async function loadVectors(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  hashes: string[],
): Promise<Map<string, number[]>> {
  const out = new Map<string, number[]>()
  if (!hashes.length) return out
  const rows = await dbAllInChunks<{ text_hash: string; vector_json: string }>(
    db,
    (inSql) =>
      `SELECT text_hash, vector_json FROM text_embeddings
       WHERE text_hash IN ${inSql} AND model = ?`,
    hashes,
    [EMBED_MODEL],
  )
  for (const row of rows) {
    try {
      const vector = JSON.parse(String(row.vector_json)) as number[]
      if (Array.isArray(vector) && vector.length >= 8) {
        out.set(String(row.text_hash), vector)
      }
    } catch {
      /* skip a bad row */
    }
  }
  return out
}

async function saveVector(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  hash: string,
  vector: number[],
): Promise<void> {
  await dbRun(
    db,
    `INSERT INTO text_embeddings (text_hash, model, vector_json, embedded_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(text_hash, model) DO UPDATE SET
       vector_json = excluded.vector_json,
       embedded_at = excluded.embedded_at`,
    [hash, EMBED_MODEL, JSON.stringify(vector), nowIso()],
  )
}
