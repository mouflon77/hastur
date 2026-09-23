import {
  dbAll,
  dbFirst,
  dbRun,
  getDb,
  newId,
  nowIso,
  toJson,
} from '#/data/db'
import {
  type AdminPermissions,
  type AdminRole,
  type AdminUser,
  defaultPermissions,
  normalizeEmail,
  parsePermissions,
} from '#/data/adminTypes'
import {
  memoryDeleteAdmin,
  memoryListAdmins,
  memoryUpsertAdmin,
} from '#/data/memory'

function mapAdmin(row: Record<string, unknown>): AdminUser {
  const role = (row.role === 'super' ? 'super' : 'admin') as AdminRole
  let permsRaw: unknown = row.permissions
  if (typeof permsRaw === 'string') {
    try {
      permsRaw = JSON.parse(permsRaw)
    } catch {
      permsRaw = {}
    }
  }
  return {
    id: String(row.id),
    email: normalizeEmail(String(row.email)),
    role,
    permissions: parsePermissions(permsRaw, role),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: row.created_by == null ? null : String(row.created_by),
  }
}

async function envSuperEmailAsync(): Promise<string | null> {
  try {
    const { getServerEnv } = await import('#/server/env.server')
    const e = await getServerEnv('SUPER_ADMIN_EMAIL')
    return e ? normalizeEmail(e) : null
  } catch {
    const e = process.env.SUPER_ADMIN_EMAIL?.trim()
    return e ? normalizeEmail(e) : null
  }
}

/** Resolve allowlisted admin by email (env super or DB/memory row). */
export async function findAdminByEmail(
  email: string,
): Promise<AdminUser | null> {
  const normalized = normalizeEmail(email)
  if (!normalized) return null

  const envSuper = await envSuperEmailAsync()
  const db = await getDb()

  let row: AdminUser | null = null
  if (!db) {
    row =
      memoryListAdmins().find((a) => a.email === normalized) ?? null
  } else {
    const found = await dbFirst(
      db,
      `SELECT * FROM admins WHERE email = ? COLLATE NOCASE`,
      [normalized],
    )
    row = found ? mapAdmin(found) : null
  }

  if (envSuper && normalized === envSuper) {
    if (row) {
      return {
        ...row,
        role: 'super',
        permissions: defaultPermissions('super'),
        from_env: true,
      }
    }
    const now = nowIso()
    return {
      id: 'env-super',
      email: envSuper,
      role: 'super',
      permissions: defaultPermissions('super'),
      created_at: now,
      updated_at: now,
      created_by: null,
      from_env: true,
    }
  }

  return row
}

export async function listAdmins(): Promise<AdminUser[]> {
  const envSuper = await envSuperEmailAsync()
  const db = await getDb()
  const rows = !db
    ? memoryListAdmins()
    : (await dbAll(db, `SELECT * FROM admins ORDER BY created_at ASC`)).map(
        mapAdmin,
      )

  const byEmail = new Map(rows.map((r) => [r.email, r]))
  if (envSuper && !byEmail.has(envSuper)) {
    const now = nowIso()
    byEmail.set(envSuper, {
      id: 'env-super',
      email: envSuper,
      role: 'super',
      permissions: defaultPermissions('super'),
      created_at: now,
      updated_at: now,
      created_by: null,
      from_env: true,
    })
  } else if (envSuper && byEmail.has(envSuper)) {
    const existing = byEmail.get(envSuper)!
    byEmail.set(envSuper, {
      ...existing,
      role: 'super',
      permissions: defaultPermissions('super'),
      from_env: true,
    })
  }

  return [...byEmail.values()].sort((a, b) =>
    a.email.localeCompare(b.email),
  )
}

export async function upsertAdmin(input: {
  email: string
  role: AdminRole
  permissions?: Partial<AdminPermissions>
  createdBy: string
}): Promise<AdminUser> {
  const email = normalizeEmail(input.email)
  if (!email || !email.includes('@')) {
    throw new Error('Valid email required')
  }

  const envSuper = await envSuperEmailAsync()
  if (envSuper && email === envSuper) {
    throw new Error('Env super admin is managed via SUPER_ADMIN_EMAIL')
  }

  const role = input.role === 'super' ? 'super' : 'admin'
  const permissions = {
    ...defaultPermissions(role),
    ...input.permissions,
  }
  if (role === 'super') permissions.manage_admins = true

  const db = await getDb()
  const now = nowIso()

  if (!db) {
    return memoryUpsertAdmin({
      email,
      role,
      permissions,
      createdBy: input.createdBy,
    })
  }

  const existing = await dbFirst(
    db,
    `SELECT * FROM admins WHERE email = ? COLLATE NOCASE`,
    [email],
  )

  if (existing) {
    await dbRun(
      db,
      `UPDATE admins SET role = ?, permissions = ?, updated_at = ? WHERE id = ?`,
      [role, toJson(permissions), now, existing.id],
    )
    return mapAdmin({
      ...existing,
      role,
      permissions: toJson(permissions),
      updated_at: now,
    })
  }

  const id = newId()
  await dbRun(
    db,
    `INSERT INTO admins (id, email, role, permissions, created_at, updated_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, email, role, toJson(permissions), now, now, input.createdBy],
  )
  return {
    id,
    email,
    role,
    permissions,
    created_at: now,
    updated_at: now,
    created_by: input.createdBy,
  }
}

export async function deleteAdmin(email: string): Promise<void> {
  const normalized = normalizeEmail(email)
  const envSuper = await envSuperEmailAsync()
  if (envSuper && normalized === envSuper) {
    throw new Error('Cannot remove the env super admin')
  }

  const db = await getDb()
  if (!db) {
    memoryDeleteAdmin(normalized)
    return
  }
  await dbRun(db, `DELETE FROM admins WHERE email = ? COLLATE NOCASE`, [
    normalized,
  ])
}

export function canManageAdmins(user: {
  role: AdminRole
  permissions: AdminPermissions
}): boolean {
  return user.role === 'super' || Boolean(user.permissions.manage_admins)
}
