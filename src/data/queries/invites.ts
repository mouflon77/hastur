import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryClaimInvite,
  memoryInsertInvites,
  memoryListInvites,
  memoryMarkInviteCopied,
  memoryPeekInvite,
} from '#/data/memory'
import { normalizeInviteCode, randomInviteCode } from '#/lib/inviteCode'

export type InviteCode = {
  id: string
  code: string
  created_at: string
  created_by: string
  copied_at: string | null
  activated_at: string | null
  activated_by: string | null
  /** Profile name when the claimer has set one. */
  activated_member_name: string | null
}

function mapInvite(row: Record<string, unknown>): InviteCode {
  const name =
    row.activated_member_name == null
      ? ''
      : String(row.activated_member_name).trim()
  return {
    id: String(row.id),
    code: normalizeInviteCode(String(row.code)),
    created_at: String(row.created_at),
    created_by: String(row.created_by),
    copied_at: row.copied_at ? String(row.copied_at) : null,
    activated_at: row.activated_at ? String(row.activated_at) : null,
    activated_by: row.activated_by
      ? normalizeEmail(String(row.activated_by))
      : null,
    activated_member_name: name || null,
  }
}

export async function listInviteCodes(): Promise<InviteCode[]> {
  const db = await getDb()
  if (!db) return memoryListInvites()
  try {
    const rows = await dbAll<Record<string, unknown>>(
      db,
      `SELECT i.id, i.code, i.created_at, i.created_by, i.copied_at,
              i.activated_at, i.activated_by, m.name AS activated_member_name
       FROM invite_codes i
       LEFT JOIN members m ON m.email = i.activated_by COLLATE NOCASE
       ORDER BY i.created_at DESC`,
    )
    return rows.map(mapInvite)
  } catch {
    const rows = await dbAll<Record<string, unknown>>(
      db,
      `SELECT id, code, created_at, created_by, activated_at, activated_by
       FROM invite_codes
       ORDER BY created_at DESC`,
    )
    return rows.map(mapInvite)
  }
}

async function findInvite(code: string): Promise<InviteCode | null> {
  const db = await getDb()
  if (!db) return memoryPeekInvite(code)
  try {
    const row = await dbFirst<Record<string, unknown>>(
      db,
      `SELECT i.id, i.code, i.created_at, i.created_by, i.copied_at,
              i.activated_at, i.activated_by, m.name AS activated_member_name
       FROM invite_codes i
       LEFT JOIN members m ON m.email = i.activated_by COLLATE NOCASE
       WHERE i.code = ? COLLATE NOCASE`,
      [code],
    )
    return row ? mapInvite(row) : null
  } catch {
    const row = await dbFirst<Record<string, unknown>>(
      db,
      `SELECT id, code, created_at, created_by, activated_at, activated_by
       FROM invite_codes WHERE code = ? COLLATE NOCASE`,
      [code],
    )
    return row ? mapInvite(row) : null
  }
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

export async function markInviteCopied(id: string): Promise<InviteCode[]> {
  const db = await getDb()
  if (!db) {
    memoryMarkInviteCopied(id)
    return memoryListInvites()
  }
  await dbRun(
    db,
    `UPDATE invite_codes
     SET copied_at = COALESCE(copied_at, ?)
     WHERE id = ? AND activated_at IS NULL`,
    [nowIso(), id],
  )
  return listInviteCodes()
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
      copied_at: null,
      activated_at: null,
      activated_by: null,
      activated_member_name: null,
    })
  }
  const db = await getDb()
  if (!db) return memoryInsertInvites(batch)
  for (const row of batch) {
    try {
      await dbRun(
        db,
        `INSERT INTO invite_codes
          (id, code, created_at, created_by, copied_at, activated_at, activated_by)
         VALUES (?, ?, ?, ?, NULL, NULL, NULL)`,
        [row.id, row.code, row.created_at, row.created_by],
      )
    } catch {
      await dbRun(
        db,
        `INSERT INTO invite_codes (id, code, created_at, created_by, activated_at, activated_by)
         VALUES (?, ?, ?, ?, NULL, NULL)`,
        [row.id, row.code, row.created_at, row.created_by],
      )
    }
  }
  return batch
}
