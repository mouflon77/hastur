import {
  dbAll,
  dbFirst,
  dbRun,
  getDb,
  newId,
  nowIso,
  toJson,
} from '#/data/db'
import { ensureHandleAndShareSchema } from '#/data/ensureSchema'
import {
  type AdminPermissions,
  type AdminRole,
  type AdminUser,
  asAdminRole,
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
  const role = asAdminRole(String(row.role))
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
    name: row.name == null || String(row.name).trim() === '' ? null : String(row.name),
    has_password:
      typeof row.password_hash === 'string' &&
      row.password_hash.startsWith('pbkdf2:'),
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
      name: null,
      has_password: false,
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
      name: null,
      has_password: false,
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

  const role = asAdminRole(input.role)
  const permissions = {
    ...defaultPermissions(role),
    ...(role === 'advisor' ? {} : input.permissions),
  }
  if (role === 'super') permissions.manage_admins = true
  if (role === 'advisor') {
    for (const key of Object.keys(permissions) as Array<keyof AdminPermissions>) {
      permissions[key] = false
    }
  }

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
    name: null,
    has_password: false,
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

export async function passwordHashForEmail(
  email: string,
): Promise<string | null> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    const { memoryPasswordHash } = await import('#/data/memory')
    return memoryPasswordHash(normalized)
  }
  const row = await dbFirst<{ password_hash: string | null }>(
    db,
    `SELECT password_hash FROM admins WHERE email = ? COLLATE NOCASE`,
    [normalized],
  )
  const hash = row?.password_hash
  return typeof hash === 'string' && hash.length > 0 ? hash : null
}

/** Store a personal password. Creates the env-super row if it only lived in env. */
export async function savePasswordHash(
  email: string,
  passwordHash: string,
): Promise<void> {
  const normalized = normalizeEmail(email)
  const admin = await findAdminByEmail(normalized)
  if (!admin) throw new Error('Email is not on the allowlist')
  const db = await getDb()
  const now = nowIso()
  if (!db) {
    const { memorySavePasswordHash, memoryUpsertAdmin } = await import(
      '#/data/memory'
    )
    if (admin.from_env && admin.id === 'env-super') {
      memoryUpsertAdmin({
        email: normalized,
        role: 'super',
        permissions: admin.permissions,
        createdBy: normalized,
      })
    }
    memorySavePasswordHash(normalized, passwordHash)
    return
  }
  const existing = await dbFirst(
    db,
    `SELECT id FROM admins WHERE email = ? COLLATE NOCASE`,
    [normalized],
  )
  if (!existing) {
    await dbRun(
      db,
      `INSERT INTO admins (id, email, role, permissions, password_hash, created_at, updated_at, created_by)
       VALUES (?, ?, 'super', ?, ?, ?, ?, ?)`,
      [
        newId(),
        normalized,
        toJson(defaultPermissions('super')),
        passwordHash,
        now,
        now,
        normalized,
      ],
    )
    return
  }
  await dbRun(
    db,
    `UPDATE admins SET password_hash = ?, updated_at = ? WHERE email = ? COLLATE NOCASE`,
    [passwordHash, now, normalized],
  )
}

export async function clearPasswordHash(email: string): Promise<void> {
  const normalized = normalizeEmail(email)
  const admin = await findAdminByEmail(normalized)
  if (!admin) throw new Error('Email is not on the allowlist')
  const db = await getDb()
  const now = nowIso()
  if (!db) {
    const { memorySavePasswordHash, memoryUpsertAdmin } = await import(
      '#/data/memory'
    )
    if (admin.id === 'env-super') {
      memoryUpsertAdmin({
        email: normalized,
        role: 'super',
        permissions: admin.permissions,
        createdBy: normalized,
      })
    }
    memorySavePasswordHash(normalized, 'pending:reset')
    return
  }
  const existing = await dbFirst(
    db,
    `SELECT id FROM admins WHERE email = ? COLLATE NOCASE`,
    [normalized],
  )
  if (!existing) {
    await dbRun(
      db,
      `INSERT INTO admins (id, email, role, permissions, password_hash, created_at, updated_at, created_by)
       VALUES (?, ?, 'super', ?, 'pending:reset', ?, ?, ?)`,
      [
        newId(),
        normalized,
        toJson(defaultPermissions('super')),
        now,
        now,
        normalized,
      ],
    )
    return
  }
  await dbRun(
    db,
    `UPDATE admins SET password_hash = 'pending:reset', updated_at = ? WHERE email = ? COLLATE NOCASE`,
    [now, normalized],
  )
}

export async function createPasswordReset(email: string): Promise<string> {
  const normalized = normalizeEmail(email)
  const admin = await findAdminByEmail(normalized)
  if (!admin) throw new Error('Email is not on the allowlist')
  const { hashResetToken, newResetToken } = await import(
    '#/server/password.server'
  )
  const token = newResetToken()
  const tokenHash = await hashResetToken(token)
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const db = await getDb()
  if (!db) {
    const { memoryCreatePasswordReset } = await import('#/data/memory')
    memoryCreatePasswordReset(normalized, tokenHash, expires)
    return token
  }
  await dbRun(db, `DELETE FROM password_resets WHERE email = ? COLLATE NOCASE`, [
    normalized,
  ])
  await dbRun(
    db,
    `INSERT INTO password_resets (id, email, token_hash, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [newId(), normalized, tokenHash, expires, nowIso()],
  )
  return token
}

export async function emailForResetToken(token: string): Promise<string | null> {
  const { hashResetToken } = await import('#/server/password.server')
  const tokenHash = await hashResetToken(token)
  const db = await getDb()
  const now = nowIso()
  if (!db) {
    const { memoryEmailForResetToken } = await import('#/data/memory')
    return memoryEmailForResetToken(tokenHash, now)
  }
  const row = await dbFirst<{ email: string }>(
    db,
    `SELECT email FROM password_resets
     WHERE token_hash = ? AND expires_at > ?`,
    [tokenHash, now],
  )
  return row ? normalizeEmail(row.email) : null
}

export async function consumePasswordReset(token: string): Promise<string | null> {
  const email = await emailForResetToken(token)
  if (!email) return null
  const { hashResetToken } = await import('#/server/password.server')
  const tokenHash = await hashResetToken(token)
  const db = await getDb()
  if (!db) {
    const { memoryConsumePasswordReset } = await import('#/data/memory')
    memoryConsumePasswordReset(tokenHash)
    return email
  }
  await dbRun(db, `DELETE FROM password_resets WHERE token_hash = ?`, [tokenHash])
  return email
}

export async function findAdminByName(name: string): Promise<AdminUser | null> {
  const db = await getDb()
  if (db) await ensureHandleAndShareSchema(db)
  if (!db) {
    const key = name.toLowerCase()
    return memoryListAdmins().find((a) => a.name?.toLowerCase() === key) ?? null
  }
  const row = await dbFirst(
    db,
    `SELECT * FROM admins WHERE name = ? COLLATE NOCASE LIMIT 1`,
    [name],
  )
  return row ? mapAdmin(row) : null
}

/** Store a handle on an admin row. Env super is inserted the first time they choose one. */
export async function updateAdminName(email: string, name: string): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    const { memorySetAdminName } = await import('#/data/memory')
    memorySetAdminName(normalized, name)
    return
  }
  await ensureHandleAndShareSchema(db)
  const now = nowIso()
  try {
    const existing = await dbFirst<{ id: string }>(
      db,
      `SELECT id FROM admins WHERE email = ? COLLATE NOCASE`,
      [normalized],
    )
    if (existing) {
      await dbRun(
        db,
        `UPDATE admins SET name = ?, updated_at = ? WHERE id = ?`,
        [name, now, existing.id],
      )
      return
    }
    const envSuper = await envSuperEmailAsync()
    if (!envSuper || normalized !== envSuper) throw new Error('Account not found')
    await dbRun(
      db,
      `INSERT INTO admins
         (id, email, role, permissions, created_at, updated_at, created_by, name)
       VALUES (?, ?, 'super', '{}', ?, ?, NULL, ?)`,
      [newId(), normalized, now, now, name],
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (/unique/i.test(message)) throw new Error('That handle is already taken')
    throw err
  }
}

export function canManageAdmins(user: {
  role: AdminRole | 'member'
  permissions: AdminPermissions
}): boolean {
  return user.role === 'super' || Boolean(user.permissions.manage_admins)
}
