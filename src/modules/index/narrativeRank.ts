import { dbAll, dbAllInChunks, dbRun, getDb, nowIso } from '#/data/db'
import type { Launch } from '#/data/types'
import { EMBED_MODEL, geminiEmbedBatch, getGeminiKey } from '#/modules/index/gemini'

/**
 * Cosine floor for a coin story against the post.
 * 0.62 is the lowest alignment that still counts. Below 0.60 is noise and is dropped.
 */
export const STORY_MATCH_THRESHOLD = 0.62

const EMBED_CAP = 4
const LOOKUP_CAP = 200

export type StoryRank = {
  address: string
  cosine: number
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
 * Embed coin descriptions that are not cached yet.
 * At most four new vectors per call so a chain tick stays small.
 */
export async function cacheLaunchStoryVectors(): Promise<number> {
  const db = await getDb()
  if (!db) return 0
  const rows = await dbAll<{ description: string }>(
    db,
    `SELECT description FROM launches
     WHERE description IS NOT NULL AND length(trim(description)) > 0
     LIMIT ?`,
    [LOOKUP_CAP],
  )
  return embedMissing(
    rows.map((row) => String(row.description)),
    EMBED_CAP,
  )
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

/**
 * Pair a post summary with each cached coin story.
 * Returned high to low. Coins under `threshold` are still included so the
 * matcher can refuse a ticker hit whose story is about something else.
 * No key, no cache, or a failed embed returns [] and the word overlap rules stay.
 */
export async function rankCoinStories(
  summaryText: string,
  launches: Launch[],
  opts?: { threshold?: number },
): Promise<StoryRank[]> {
  const summary = summaryText.trim()
  const described = launches.filter((launch) => (launch.description ?? '').trim().length > 0)
  if (!summary || !described.length || !getGeminiKey()) return []

  const db = await getDb()
  if (!db) return []

  try {
    const summaryHash = await textHash(summary)
    const hashes = await Promise.all(
      described.map((launch) => textHash(launch.description!.trim())),
    )
    const cached = await loadVectors(db, [...new Set([summaryHash, ...hashes])])
    const missing = described
      .map((launch, i) => ({ launch, hash: hashes[i]! }))
      .filter((row) => !cached.has(row.hash))
      .slice(0, 8)
    if (missing.length) {
      const vectors = await geminiEmbedBatch(
        missing.map((row) => row.launch.description!.trim()),
      )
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
    for (let i = 0; i < described.length; i++) {
      const vector = cached.get(hashes[i]!)
      if (!vector) continue
      ranked.push({
        address: described[i]!.address.toLowerCase(),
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
