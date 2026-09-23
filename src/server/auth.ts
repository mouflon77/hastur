import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  canManageAdmins,
  deleteAdmin,
  findAdminByEmail,
  listAdmins,
  upsertAdmin,
} from '#/data/queries/admins'
import {
  ADMIN_PERMISSION_KEYS,
  type AdminPermissionKey,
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
} from '#/server/session'

function adminPasswordConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim())
}

function passwordMatches(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD?.trim() ?? ''
  if (!expected) return false
  if (input.length !== expected.length) return false
  let out = 0
  for (let i = 0; i < input.length; i++) {
    out |= input.charCodeAt(i) ^ expected.charCodeAt(i)
  }
  return out === 0
}

/** Throw unless an admin session is present. */
export async function requireAdminSession(): Promise<AdminSession> {
  const session = await readAdminSession()
  if (!session) throw new Error('Unauthorized')
  // Re-check allowlist in case the user was removed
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

export const getAdminSessionFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const session = await readAdminSession()
    if (!session) return null
    const admin = await findAdminByEmail(session.email)
    if (!admin) {
      clearAdminSession()
      return null
    }
    return sessionFromAdmin(admin)
  },
)

export const loginAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        password: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    if (!adminPasswordConfigured()) {
      throw new Error('ADMIN_PASSWORD is not configured on the server')
    }
    // Constant-ish check: always look up + compare password
    const admin = await findAdminByEmail(data.email)
    const ok = Boolean(admin) && passwordMatches(data.password)
    if (!ok || !admin) {
      throw new Error('Invalid email or password')
    }
    const session = sessionFromAdmin(admin)
    await issueAdminSession(session)
    return session
  })

export const logoutAdminFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    clearAdminSession()
    return { ok: true as const }
  },
)

export const listAdminsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    await requireSuperSession()
    return listAdmins()
  },
)

const permissionsSchema = z
  .object({
    settings: z.boolean().optional(),
    match_lab: z.boolean().optional(),
    lifecycle: z.boolean().optional(),
    tiktok_status: z.boolean().optional(),
    chain_pass: z.boolean().optional(),
    manage_admins: z.boolean().optional(),
  })
  .optional()

export const upsertAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        role: z.enum(['super', 'admin']),
        permissions: permissionsSchema,
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const actor = await requireSuperSession()
    const permissions = sanitizePermissions(
      data.role,
      data.permissions as Partial<AdminPermissions> | undefined,
    )
    return upsertAdmin({
      email: data.email,
      role: data.role,
      permissions,
      createdBy: actor.email,
    })
  })

export const deleteAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email() }).parse(data),
  )
  .handler(async ({ data }) => {
    const actor = await requireSuperSession()
    if (normalizeEmail(data.email) === actor.email) {
      throw new Error('Cannot remove your own admin access')
    }
    await deleteAdmin(data.email)
    return { ok: true as const }
  })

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

export type { AdminPermissionKey, AdminSession }
