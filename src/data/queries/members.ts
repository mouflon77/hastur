import { dbAll, dbRun, getDb, newId, nowIso } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryAddMember,
  memoryDeleteMember,
  memoryListMembers,
} from '#/data/memory'

export type MemberUser = {
  id: string
  email: string
  created_at: string
  created_by: string | null
}

function mapMember(row: Record<string, unknown>): MemberUser {
  return {
    id: String(row.id),
    email: normalizeEmail(String(row.email)),
    created_at: String(row.created_at),
    created_by: row.created_by ? String(row.created_by) : null,
  }
}

export async function listMembers(): Promise<MemberUser[]> {
  const db = await getDb()
  if (!db) return memoryListMembers()
  const rows = await dbAll<Record<string, unknown>>(
    db,
    `SELECT id, email, created_at, created_by FROM members ORDER BY email`,
  )
  return rows.map(mapMember)
}

export async function findMemberByEmail(
  email: string,
): Promise<MemberUser | null> {
  const normalized = normalizeEmail(email)
  const members = await listMembers()
  return members.find((m) => m.email === normalized) ?? null
}

export async function addMember(
  email: string,
  createdBy: string,
): Promise<MemberUser> {
  const normalized = normalizeEmail(email)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Enter a valid email')
  }
  const db = await getDb()
  if (!db) return memoryAddMember(normalized, createdBy)
  const existing = await findMemberByEmail(normalized)
  if (existing) return existing
  const row: MemberUser = {
    id: newId(),
    email: normalized,
    created_at: nowIso(),
    created_by: createdBy,
  }
  await dbRun(
    db,
    `INSERT INTO members (id, email, created_at, created_by) VALUES (?, ?, ?, ?)`,
    [row.id, row.email, row.created_at, row.created_by],
  )
  return row
}

export async function deleteMember(email: string): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    memoryDeleteMember(normalized)
    return
  }
  await dbRun(db, `DELETE FROM members WHERE email = ? COLLATE NOCASE`, [
    normalized,
  ])
}
