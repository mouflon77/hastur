/**
 * Admin auth helpers — server-only.
 * Client code must only import createServerFn wrappers from `#/server/auth`.
 */
import {
  canManageAdmins,
  deleteAdmin,
  findAdminByEmail,
  listAdmins,
  upsertAdmin,
} from '#/data/queries/admins'
import {
  ADMIN_PERMISSION_KEYS,
  type AdminPermissions,
  type AdminRole,
  type AdminSession,
  normalizeEmail,
} from '#/data/adminTypes'
import {
  clearAdminSession,
  issueAdminSession,
  readAdminSession,
  sessionFromAdmin,
} from '#/server/session.server'
import { getServerEnv } from '#/server/env.server'

async function adminPasswordConfigured(): Promise<boolean> {
  return Boolean(await getServerEnv('ADMIN_PASSWORD'))
}

async function passwordMatches(input: string): Promise<boolean> {
  const expected = (await getServerEnv('ADMIN_PASSWORD')) ?? ''
  if (!expected) return false
  if (input.length !== expected.length) return false
  let out = 0
  for (let i = 0; i < input.length; i++) {
    out |= input.charCodeAt(i) ^ expected.charCodeAt(i)
  }
  return out === 0
}

export async function requireAdminSession(): Promise<AdminSession> {
  const session = await readAdminSession()
  if (!session) throw new Error('Unauthorized')
  const admin = await findAdminByEmail(session.email)
  if (!admin) {
    clearAdminSession()
    throw new Error('Unauthorized')
  }
  return sessionFromAdmin(admin)
}

export async function requireSuperSession(): Promise<AdminSession> {
  const session = await requireAdminSession()
  if (!canManageAdmins(session)) {
    throw new Error('Forbidden — super admin required')
  }
  return session
}

export async function getAdminSession(): Promise<AdminSession | null> {
  const session = await readAdminSession()
  if (!session) return null
  const admin = await findAdminByEmail(session.email)
  if (!admin) {
    clearAdminSession()
    return null
  }
  return sessionFromAdmin(admin)
}

export async function loginAdmin(input: {
  email: string
  password: string
}): Promise<AdminSession> {
  if (!(await adminPasswordConfigured())) {
    const status = await import('#/server/env.server').then((m) =>
      m.adminEnvStatus(),
    )
    throw new Error(
      `ADMIN_PASSWORD secret missing on Worker (password=${status.ADMIN_PASSWORD}, SUPER_ADMIN_EMAIL=${status.SUPER_ADMIN_EMAIL}). Add Secret ADMIN_PASSWORD on Worker "hastur" (exact name), then redeploy.`,
    )
  }
  const admin = await findAdminByEmail(input.email)
  const ok = Boolean(admin) && (await passwordMatches(input.password))
  if (!ok || !admin) {
    throw new Error('Invalid email or password')
  }
  const session = sessionFromAdmin(admin)
  await issueAdminSession(session)
  return session
}

export async function logoutAdmin(): Promise<void> {
  clearAdminSession()
}

export async function listAdminsForSuper(): Promise<
  Awaited<ReturnType<typeof listAdmins>>
> {
  await requireSuperSession()
  return listAdmins()
}

export async function upsertAdminForSuper(input: {
  email: string
  role: AdminRole
  permissions?: Partial<AdminPermissions>
}) {
  const actor = await requireSuperSession()
  const permissions = sanitizePermissions(input.role, input.permissions)
  return upsertAdmin({
    email: input.email,
    role: input.role,
    permissions,
    createdBy: actor.email,
  })
}

export async function deleteAdminForSuper(email: string) {
  const actor = await requireSuperSession()
  if (normalizeEmail(email) === actor.email) {
    throw new Error('Cannot remove your own admin access')
  }
  await deleteAdmin(email)
}

function sanitizePermissions(
  role: AdminRole,
  patch?: Partial<AdminPermissions>,
): Partial<AdminPermissions> {
  const out: Partial<AdminPermissions> = {}
  if (!patch) return out
  for (const key of ADMIN_PERMISSION_KEYS) {
    if (typeof patch[key] === 'boolean') out[key] = patch[key]
  }
  if (role === 'super') out.manage_admins = true
  return out
}
