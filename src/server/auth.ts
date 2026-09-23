/**
 * Admin auth server functions — safe to import from client components.
 * Handlers dynamically load `#/server/auth.server` so cookie APIs stay server-only.
 */
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import type { AdminPermissionKey, AdminSession } from '#/data/adminTypes'

export const getAdminSessionFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getAdminSession } = await import('#/server/auth.server')
    return getAdminSession()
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
    const { loginAdmin } = await import('#/server/auth.server')
    return loginAdmin(data)
  })

export const logoutAdminFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { logoutAdmin } = await import('#/server/auth.server')
    await logoutAdmin()
    return { ok: true as const }
  },
)

export const listAdminsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { listAdminsForSuper } = await import('#/server/auth.server')
    return listAdminsForSuper()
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
    const { upsertAdminForSuper } = await import('#/server/auth.server')
    return upsertAdminForSuper({
      email: data.email,
      role: data.role,
      permissions: data.permissions ?? undefined,
    })
  })

export const deleteAdminFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email() }).parse(data),
  )
  .handler(async ({ data }) => {
    const { deleteAdminForSuper } = await import('#/server/auth.server')
    await deleteAdminForSuper(data.email)
    return { ok: true as const }
  })

export type { AdminPermissionKey, AdminSession }
