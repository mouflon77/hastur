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

export const requestLoginCodeFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        inviteCode: z.string().max(40).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { requestLoginCode } = await import('#/server/auth.server')
    return requestLoginCode(data.email, data.inviteCode)
  })

export const verifyLoginCodeFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        code: z.string().trim().min(6).max(12),
        inviteCode: z.string().max(40).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { verifyLoginCode } = await import('#/server/auth.server')
    return verifyLoginCode(data)
  })

export const requestEarlyAccessFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        pumpfun_url: z.string().max(300).optional().nullable(),
        fomo_url: z.string().max(300).optional().nullable(),
        pons_url: z.string().max(300).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { requestEarlyAccess } = await import('#/server/auth.server')
    return requestEarlyAccess(data)
  })

export const listAccessRequestsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { listAccessRequestsForAdmin } = await import('#/server/auth.server')
    return listAccessRequestsForAdmin()
  },
)

export const decideEarlyAccessFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        decision: z.enum(['approved', 'declined']),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { decideEarlyAccess } = await import('#/server/auth.server')
    return decideEarlyAccess(data.email, data.decision)
  })

export const listInvitesFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { listInvitesForAdmin } = await import('#/server/auth.server')
    return listInvitesForAdmin()
  },
)

export const generateInvitesFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { generateInvitesForAdmin } = await import('#/server/auth.server')
    return generateInvitesForAdmin()
  },
)

export const markInviteCopiedFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ id: z.string().min(1).max(80) }).parse(data),
  )
  .handler(async ({ data }) => {
    const { markInviteCopiedForAdmin } = await import('#/server/auth.server')
    return markInviteCopiedForAdmin(data.id)
  })

export const listMembersFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { listMembersForSuper } = await import('#/server/auth.server')
    return listMembersForSuper()
  },
)

export const addMemberFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email() }).parse(data),
  )
  .handler(async ({ data }) => {
    const { addMemberForSuper } = await import('#/server/auth.server')
    return addMemberForSuper(data.email)
  })

export const setMemberHandleFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email(), name: z.string().min(1).max(40) }).parse(data),
  )
  .handler(async ({ data }) => {
    const { setMemberHandleForAdmin } = await import('#/server/auth.server')
    return setMemberHandleForAdmin(data.email, data.name)
  })

export const revokeMemberHandleFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email() }).parse(data),
  )
  .handler(async ({ data }) => {
    const { revokeMemberHandleForAdmin } = await import('#/server/auth.server')
    return revokeMemberHandleForAdmin(data.email)
  })

export const deleteMemberFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email() }).parse(data),
  )
  .handler(async ({ data }) => {
    const { deleteMemberForSuper } = await import('#/server/auth.server')
    await deleteMemberForSuper(data.email)
    return { ok: true as const }
  })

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

export const setOwnPasswordFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        currentPassword: z.string().min(1),
        nextPassword: z.string().min(8).max(200),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { setOwnPassword } = await import('#/server/auth.server')
    return setOwnPassword(data)
  })

export const setPasswordFromResetFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        token: z.string().min(10),
        password: z.string().min(8).max(200),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { setPasswordFromReset } = await import('#/server/auth.server')
    return setPasswordFromReset(data)
  })

export const resetLinkForSuperFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ email: z.string().email() }).parse(data),
  )
  .handler(async ({ data }) => {
    const { resetLinkForSuper } = await import('#/server/auth.server')
    return resetLinkForSuper(data.email)
  })

export const setProfileNameFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ name: z.string().min(1).max(40) }).parse(data),
  )
  .handler(async ({ data }) => {
    const { setProfileName } = await import('#/server/auth.server')
    return setProfileName(data.name)
  })

export const getMyOnboardingFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { getMyOnboarding } = await import('#/server/auth.server')
    return getMyOnboarding()
  },
)

export const saveOnboardingAnswerFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        questionId: z.string().min(1).max(40),
        optionId: z.string().min(1).max(40),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { saveOnboardingAnswer } = await import('#/server/auth.server')
    return saveOnboardingAnswer(data)
  })

export const onboardingStatsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { onboardingStatsForAdmin } = await import('#/server/auth.server')
    return onboardingStatsForAdmin()
  },
)

export const audienceStatsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { audienceStatsForAdmin } = await import('#/server/auth.server')
    return audienceStatsForAdmin()
  },
)

export const recordReturnVisitsFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { recordReturnVisits } = await import('#/server/auth.server')
    return recordReturnVisits(data.days)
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
        role: z.enum(['super', 'admin', 'advisor']),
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
