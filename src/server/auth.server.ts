/**
 * Admin auth helpers — server-only.
 * Client code must only import createServerFn wrappers from `#/server/auth`.
 */
import {
  canManageAdmins,
  clearPasswordHash,
  consumePasswordReset,
  createPasswordReset,
  deleteAdmin,
  findAdminByEmail,
  listAdmins,
  passwordHashForEmail,
  savePasswordHash,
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
import {
  assertPasswordLength,
  hashPassword,
  verifyPassword,
} from '#/server/password.server'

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
  const hash = await passwordHashForEmail(admin.email)
  return sessionFromAdmin({
    ...admin,
    has_password: Boolean(hash?.startsWith('pbkdf2:')),
  })
}

export async function loginAdmin(input: {
  email: string
  password: string
}): Promise<AdminSession> {
  const admin = await findAdminByEmail(input.email)
  if (!admin) throw new Error('Invalid email or password')
  const hash = await passwordHashForEmail(admin.email)
  if (hash?.startsWith('pending:')) {
    throw new Error('Use the set-password link from an admin')
  }
  if (hash) {
    if (!(await verifyPassword(input.password, hash))) {
      throw new Error('Invalid email or password')
    }
    const session = sessionFromAdmin({ ...admin, has_password: true })
    await issueAdminSession(session)
    return session
  }
  if (!(await adminPasswordConfigured())) {
    throw new Error(
      'No password on this email yet. Ask an admin for a set-password link.',
    )
  }
  if (!(await passwordMatches(input.password))) {
    throw new Error('Invalid email or password')
  }
  const session = sessionFromAdmin({ ...admin, has_password: false })
  await issueAdminSession(session)
  return session
}

export async function setOwnPassword(input: {
  currentPassword: string
  nextPassword: string
}): Promise<AdminSession> {
  const session = await requireAdminSession()
  const admin = await findAdminByEmail(session.email)
  if (!admin) throw new Error('Unauthorized')
  const hash = await passwordHashForEmail(admin.email)
  const currentOk = hash
    ? await verifyPassword(input.currentPassword, hash)
    : await passwordMatches(input.currentPassword)
  if (!currentOk) throw new Error('Current password is wrong')
  assertPasswordLength(input.nextPassword)
  await savePasswordHash(admin.email, await hashPassword(input.nextPassword))
  const next = sessionFromAdmin({ ...admin, has_password: true })
  await issueAdminSession(next)
  return next
}

export async function setPasswordFromReset(input: {
  token: string
  password: string
}): Promise<AdminSession> {
  assertPasswordLength(input.password)
  const email = await consumePasswordReset(input.token)
  if (!email) throw new Error('This reset link is invalid or expired')
  const admin = await findAdminByEmail(email)
  if (!admin) throw new Error('Email is not on the allowlist')
  await savePasswordHash(email, await hashPassword(input.password))
  const session = sessionFromAdmin({ ...admin, has_password: true })
  await issueAdminSession(session)
  return session
}

export async function resetLinkForSuper(email: string): Promise<{ token: string }> {
  await requireSuperSession()
  const admin = await findAdminByEmail(email)
  if (!admin) throw new Error('Email is not on the allowlist')
  await clearPasswordHash(admin.email)
  const token = await createPasswordReset(admin.email)
  return { token }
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
