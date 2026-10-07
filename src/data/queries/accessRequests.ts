import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryDecideAccessRequest,
  memoryListAccessRequests,
  memorySubmitAccessRequest,
} from '#/data/memory'
import type { ProfileLinks } from '#/lib/profileLinks'

export type AccessRequestStatus = 'pending' | 'approved' | 'declined'

export type AccessRequest = {
  id: string
  email: string
  status: AccessRequestStatus
  pumpfun_url: string | null
  fomo_url: string | null
  pons_url: string | null
  created_at: string
  decided_at: string | null
  decided_by: string | null
}

function mapRequest(row: Record<string, unknown>): AccessRequest {
  const status = String(row.status)
  return {
    id: String(row.id),
    email: normalizeEmail(String(row.email)),
    status: status === 'approved' || status === 'declined' ? status : 'pending',
    pumpfun_url: row.pumpfun_url ? String(row.pumpfun_url) : null,
    fomo_url: row.fomo_url ? String(row.fomo_url) : null,
    pons_url: row.pons_url ? String(row.pons_url) : null,
    created_at: String(row.created_at),
    decided_at: row.decided_at ? String(row.decided_at) : null,
    decided_by: row.decided_by ? String(row.decided_by) : null,
  }
}

const STATUS_ORDER: Record<AccessRequestStatus, number> = {
  pending: 0,
  declined: 1,
  approved: 2,
}

function sortRequests(rows: AccessRequest[]): AccessRequest[] {
  return [...rows].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    if (byStatus !== 0) return byStatus
    return b.created_at.localeCompare(a.created_at)
  })
}

const SELECT_COLS = `id, email, status, pumpfun_url, fomo_url, pons_url, created_at, decided_at, decided_by`

export async function listAccessRequests(): Promise<AccessRequest[]> {
  const db = await getDb()
  if (!db) return sortRequests(memoryListAccessRequests())
  try {
    const rows = await dbAll<Record<string, unknown>>(
      db,
      `SELECT ${SELECT_COLS} FROM access_requests`,
    )
    return sortRequests(rows.map(mapRequest))
  } catch {
    const rows = await dbAll<Record<string, unknown>>(
      db,
      `SELECT id, email, status, created_at, decided_at, decided_by FROM access_requests`,
    )
    return sortRequests(rows.map(mapRequest))
  }
}

export async function findAccessRequest(email: string): Promise<AccessRequest | null> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    return memoryListAccessRequests().find((row) => row.email === normalized) ?? null
  }
  try {
    const row = await dbFirst<Record<string, unknown>>(
      db,
      `SELECT ${SELECT_COLS}
       FROM access_requests WHERE email = ? COLLATE NOCASE`,
      [normalized],
    )
    return row ? mapRequest(row) : null
  } catch {
    const row = await dbFirst<Record<string, unknown>>(
      db,
      `SELECT id, email, status, created_at, decided_at, decided_by
       FROM access_requests WHERE email = ? COLLATE NOCASE`,
      [normalized],
    )
    return row ? mapRequest(row) : null
  }
}

/** New requests and declined ones go back to pending. Already-pending updates links. */
export async function submitAccessRequest(
  email: string,
  profiles: ProfileLinks,
): Promise<AccessRequest> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) return memorySubmitAccessRequest(normalized, profiles)
  const existing = await findAccessRequest(normalized)
  const created_at = nowIso()
  if (!existing) {
    const row: AccessRequest = {
      id: newId(),
      email: normalized,
      status: 'pending',
      pumpfun_url: profiles.pumpfun_url,
      fomo_url: profiles.fomo_url,
      pons_url: profiles.pons_url,
      created_at,
      decided_at: null,
      decided_by: null,
    }
    await dbRun(
      db,
      `INSERT INTO access_requests
        (id, email, status, pumpfun_url, fomo_url, pons_url, created_at, decided_at, decided_by)
       VALUES (?, ?, 'pending', ?, ?, ?, ?, NULL, NULL)`,
      [
        row.id,
        row.email,
        row.pumpfun_url,
        row.fomo_url,
        row.pons_url,
        row.created_at,
      ],
    )
    return row
  }
  if (existing.status === 'pending') {
    await dbRun(
      db,
      `UPDATE access_requests
       SET pumpfun_url = ?, fomo_url = ?, pons_url = ?
       WHERE email = ? COLLATE NOCASE`,
      [
        profiles.pumpfun_url,
        profiles.fomo_url,
        profiles.pons_url,
        normalized,
      ],
    )
    return {
      ...existing,
      pumpfun_url: profiles.pumpfun_url,
      fomo_url: profiles.fomo_url,
      pons_url: profiles.pons_url,
    }
  }
  await dbRun(
    db,
    `UPDATE access_requests
     SET status = 'pending',
         pumpfun_url = ?,
         fomo_url = ?,
         pons_url = ?,
         created_at = ?,
         decided_at = NULL,
         decided_by = NULL
     WHERE email = ? COLLATE NOCASE`,
    [
      profiles.pumpfun_url,
      profiles.fomo_url,
      profiles.pons_url,
      created_at,
      normalized,
    ],
  )
  return {
    ...existing,
    status: 'pending',
    pumpfun_url: profiles.pumpfun_url,
    fomo_url: profiles.fomo_url,
    pons_url: profiles.pons_url,
    created_at,
    decided_at: null,
    decided_by: null,
  }
}

export async function decideAccessRequest(
  email: string,
  status: 'approved' | 'declined',
  decidedBy: string,
): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    memoryDecideAccessRequest(normalized, status, decidedBy)
    return
  }
  await dbRun(
    db,
    `UPDATE access_requests
     SET status = ?, decided_at = ?, decided_by = ?
     WHERE email = ? COLLATE NOCASE`,
    [status, nowIso(), normalizeEmail(decidedBy), normalized],
  )
}
