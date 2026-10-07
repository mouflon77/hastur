import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryClaimInvite,
  memoryInsertInvites,
  memoryListInvites,
  memoryPeekInvite,
} from '#/data/memory'
import { normalizeInviteCode, randomInviteCode } from '#/lib/inviteCode'

export type InviteCode = {
  id: string
  code: string
  created_at: string
  created_by: string
  activated_at: string | null
  activated_by: string | null
}

function mapInvite(row: Record<string, unknown>): InviteCode {
  return {
    id: String(row.id),
    code: normalizeInviteCode(String(row.code)),
    created_at: String(row.created_at),
    created_by: String(row.created_by),
    activated_at: row.activated_at ? String(row.activated_at) : null,
    activated_by: row.activated_by ? normalizeEmail(String(row.activated_by)) : null,
  }
}

export async function listInviteCodes(): Promise<InviteCode[]> {
  const db = await getDb()
  if (!db) return memoryListInvites()
  const rows = await dbAll<Record<string, unknown>>(
    db,
    `SELECT id, code, created_at, created_by, activated_at, activated_by
     FROM invite_codes
     ORDER BY created_at DESC`,
  )
  return rows.map(mapInvite)
}

async function findInvite(code: string): Promise<InviteCode | null> {
  const db = await getDb()
  if (!db) return memoryPeekInvite(code)
  const row = await dbFirst<Record<string, unknown>>(
    db,
    `SELECT id, code, created_at, created_by, activated_at, activated_by
     FROM invite_codes WHERE code = ? COLLATE NOCASE`,
    [code],
  )
  return row ? mapInvite(row) : null
}

export async function assertInviteAvailable(raw: string): Promise<void> {
  const code = normalizeInviteCode(raw)
  if (code.length < 8) throw new Error('Enter your invite code')
  const row = await findInvite(code)
  if (!row) throw new Error('That invite code is invalid')
  if (row.activated_at) throw new Error('That invite code has already been used')
}

export async function claimInviteCode(raw: string, email: string): Promise<void> {
  const code = normalizeInviteCode(raw)
  const normalized = normalizeEmail(email)
  if (code.length < 8) throw new Error('Enter your invite code')
  const db = await getDb()
  if (!db) {
    memoryClaimInvite(code, normalized)
    return
  }
  await dbRun(
    db,
    `UPDATE invite_codes
     SET activated_at = ?, activated_by = ?
     WHERE code = ? COLLATE NOCASE AND activated_at IS NULL`,
    [nowIso(), normalized, code],
  )
  const row = await findInvite(code)
  if (!row || row.activated_by !== normalized) {
    throw new Error('That invite code is invalid or already used')
  }
}

export async function createInviteBatch(createdBy: string): Promise<InviteCode[]> {
  const creator = normalizeEmail(createdBy)
  const created_at = nowIso()
  const batch: InviteCode[] = []
  const seen = new Set<string>()
  while (batch.length < 10) {
    const code = randomInviteCode()
    if (seen.has(code)) continue
    seen.add(code)
    batch.push({
      id: newId(),
      code,
      created_at,
      created_by: creator,
      activated_at: null,
      activated_by: null,
    })
  }
  const db = await getDb()
  if (!db) return memoryInsertInvites(batch)
  for (const row of batch) {
    await dbRun(
      db,
      `INSERT INTO invite_codes (id, code, created_at, created_by, activated_at, activated_by)
       VALUES (?, ?, ?, ?, NULL, NULL)`,
      [row.id, row.code, row.created_at, row.created_by],
    )
  }
  return batch
}
