import { dbAll, dbRun, getDb, newId, nowIso } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryInsertLoginCode,
  memoryListLoginCodes,
  memoryUpdateLoginCode,
} from '#/data/memory'

const HOUR_MS = 60 * 60 * 1000
const MIN_GAP_MS = 60 * 1000
const MAX_PER_HOUR = 5
const MAX_ATTEMPTS = 5

export type LoginCodeRow = {
  id: string
  email: string
  code_hash: string
  expires_at: string
  attempts: number
  created_at: string
}

function mapCode(row: Record<string, unknown>): LoginCodeRow {
  return {
    id: String(row.id),
    email: normalizeEmail(String(row.email)),
    code_hash: String(row.code_hash),
    expires_at: String(row.expires_at),
    attempts: Number(row.attempts) || 0,
    created_at: String(row.created_at),
  }
}

async function codesFor(email: string): Promise<LoginCodeRow[]> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) return memoryListLoginCodes(normalized)
  const rows = await dbAll<Record<string, unknown>>(
    db,
    `SELECT id, email, code_hash, expires_at, attempts, created_at
     FROM login_codes WHERE email = ? ORDER BY created_at DESC`,
    [normalized],
  )
  return rows.map(mapCode)
}

/** True when another code must not be sent yet. */
export async function loginCodeSendBlocked(email: string): Promise<boolean> {
  const now = Date.now()
  const recent = (await codesFor(email)).filter(
    (row) => now - Date.parse(row.created_at) < HOUR_MS,
  )
  if (recent.length >= MAX_PER_HOUR) return true
  const newest = recent[0]
  if (newest && now - Date.parse(newest.created_at) < MIN_GAP_MS) return true
  return false
}

export async function insertLoginCode(
  email: string,
  codeHash: string,
): Promise<string> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  const row: LoginCodeRow = {
    id: newId(),
    email: normalized,
    code_hash: codeHash,
    expires_at: new Date(Date.now() + 10 * 365 * 24 * HOUR_MS).toISOString(),
    attempts: 0,
    created_at: nowIso(),
  }
  if (!db) {
    memoryInsertLoginCode(row)
    return row.id
  }
  await dbRun(
    db,
    `INSERT INTO login_codes (id, email, code_hash, expires_at, attempts, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
    [row.id, row.email, row.code_hash, row.expires_at, row.created_at],
  )
  return row.id
}

export async function latestLoginCode(
  email: string,
): Promise<LoginCodeRow | null> {
  return (await codesFor(email))[0] ?? null
}

/** Every unused code for this email, newest first. Older ones stay valid. */
export async function loginCodesFor(email: string): Promise<LoginCodeRow[]> {
  return codesFor(email)
}

export async function deleteLoginCode(id: string): Promise<void> {
  const db = await getDb()
  if (!db) {
    memoryUpdateLoginCode(id, { remove: true })
    return
  }
  await dbRun(db, `DELETE FROM login_codes WHERE id = ?`, [id])
}

export async function bumpLoginCodeAttempt(id: string): Promise<number> {
  const db = await getDb()
  if (!db) return memoryUpdateLoginCode(id, { bump: true })
  await dbRun(
    db,
    `UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?`,
    [id],
  )
  const rows = await dbAll<{ attempts: number }>(
    db,
    `SELECT attempts FROM login_codes WHERE id = ?`,
    [id],
  )
  return Number(rows[0]?.attempts ?? MAX_ATTEMPTS)
}

export async function deleteLoginCodes(email: string): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    memoryUpdateLoginCode(normalized, { clearEmail: true })
    return
  }
  await dbRun(db, `DELETE FROM login_codes WHERE email = ?`, [normalized])
}

export const LOGIN_CODE_MAX_ATTEMPTS = MAX_ATTEMPTS
