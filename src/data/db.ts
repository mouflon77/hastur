/**
 * Cloudflare D1 access for Hastur.
 * Binding name: DB (see wrangler.toml).
 * Falls back to null → in-memory store when D1 is unavailable.
 *
 * Uses `cloudflare:workers` env (Vite CF plugin + Workers runtime).
 * Cron injects via `setDbOverride`. Do not import `wrangler` here — it breaks the Worker SSR bundle.
 */

export type HasturDb = D1Database

let cached: HasturDb | null | undefined
let overrideDb: HasturDb | null = null

/** Cron / tests can inject the binding when `cloudflare:workers` is unavailable. */
export function setDbOverride(db: HasturDb | null) {
  overrideDb = db
  cached = undefined
}

export async function getDb(): Promise<HasturDb | null> {
  if (overrideDb) return overrideDb
  if (cached !== undefined) return cached

  try {
    const { env } = await import('cloudflare:workers')
    const db = (env as { DB?: HasturDb }).DB
    if (db) {
      cached = db
      return db
    }
  } catch {
    /* not running inside Workers / CF vite env */
  }

  cached = null
  return null
}

export function hasDbSyncHint(): boolean {
  return overrideDb != null || cached != null
}

export function newId(): string {
  return crypto.randomUUID()
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function toJson(value: unknown): string {
  return JSON.stringify(value ?? null)
}

export function parseJsonArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String)
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

export function asBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1'
}

export function asNumber(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Build `IN (?, ?, ?)` placeholders + flattened binds. */
export function inClause(ids: string[]): { sql: string; binds: string[] } {
  if (!ids.length) return { sql: '(NULL)', binds: [] }
  return {
    sql: `(${ids.map(() => '?').join(', ')})`,
    binds: ids,
  }
}

/** D1 rejects very large bind lists — chunk IN queries (safe under 100). */
const D1_IN_CHUNK = 80

export async function dbAllInChunks<T extends Record<string, unknown>>(
  db: HasturDb,
  buildSql: (inSql: string) => string,
  ids: string[],
  extraBinds: unknown[] = [],
): Promise<T[]> {
  if (!ids.length) return []
  const out: T[] = []
  for (let i = 0; i < ids.length; i += D1_IN_CHUNK) {
    const chunk = ids.slice(i, i + D1_IN_CHUNK)
    const { sql, binds } = inClause(chunk)
    out.push(
      ...(await dbAll<T>(db, buildSql(sql), [...binds, ...extraBinds])),
    )
  }
  return out
}

export async function dbAll<T extends Record<string, unknown>>(
  db: HasturDb,
  sql: string,
  binds: unknown[] = [],
): Promise<T[]> {
  const res = await db.prepare(sql).bind(...binds).all<T>()
  return res.results ?? []
}

export async function dbFirst<T extends Record<string, unknown>>(
  db: HasturDb,
  sql: string,
  binds: unknown[] = [],
): Promise<T | null> {
  return (await db.prepare(sql).bind(...binds).first<T>()) ?? null
}

export async function dbRun(
  db: HasturDb,
  sql: string,
  binds: unknown[] = [],
): Promise<D1Result> {
  return db.prepare(sql).bind(...binds).run()
}
