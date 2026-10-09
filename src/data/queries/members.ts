import { dbAll, dbRun, getDb, newId, nowIso } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryAddMember,
  memoryDeleteMember,
  memoryListMembers,
  memorySetMemberName,
} from '#/data/memory'

export type MemberUser = {
  id: string
  email: string
  created_at: string
  created_by: string | null
  name: string | null
}

function mapMember(row: Record<string, unknown>): MemberUser {
  const name = row.name == null ? '' : String(row.name).trim()
  return {
    id: String(row.id),
    email: normalizeEmail(String(row.email)),
    created_at: String(row.created_at),
    created_by: row.created_by ? String(row.created_by) : null,
    name: name || null,
  }
}

export async function listMembers(): Promise<MemberUser[]> {
  const db = await getDb()
  if (!db) return memoryListMembers()
  const rows = await dbAll<Record<string, unknown>>(
    db,
    `SELECT id, email, created_at, created_by, name FROM members ORDER BY email`,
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
    name: null,
  }
  await dbRun(
    db,
    `INSERT INTO members (id, email, created_at, created_by, name) VALUES (?, ?, ?, ?, ?)`,
    [row.id, row.email, row.created_at, row.created_by, null],
  )
  return row
}

export async function findMemberByName(
  name: string,
): Promise<MemberUser | null> {
  const db = await getDb()
  if (!db) {
    const members = await listMembers()
    const key = name.toLowerCase()
    return members.find((m) => m.name?.toLowerCase() === key) ?? null
  }
  const rows = await dbAll<Record<string, unknown>>(
    db,
    `SELECT id, email, created_at, created_by, name FROM members WHERE name = ? COLLATE NOCASE LIMIT 1`,
    [name],
  )
  return rows[0] ? mapMember(rows[0]) : null
}

export async function updateMemberName(
  email: string,
  name: string,
): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    memorySetMemberName(normalized, name)
    return
  }
  try {
    await dbRun(
      db,
      `UPDATE members SET name = ? WHERE email = ? COLLATE NOCASE`,
      [name, normalized],
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/unique/i.test(message)) throw new Error('That name is already taken')
    throw err
  }
}

export async function deleteMember(email: string): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    memoryDeleteMember(normalized)
    return
  }
  await dbRun(db, `DELETE FROM member_onboarding WHERE member_id IN (SELECT id FROM members WHERE email = ? COLLATE NOCASE)`, [
    normalized,
  ])
  await dbRun(db, `DELETE FROM onboarding_answers WHERE email = ? COLLATE NOCASE`, [
    normalized,
  ])
  await dbRun(db, `DELETE FROM members WHERE email = ? COLLATE NOCASE`, [
    normalized,
  ])
  await dbRun(db, `DELETE FROM member_visits WHERE email = ? COLLATE NOCASE`, [
    normalized,
  ])
}
