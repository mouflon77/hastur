import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { tokenAnalytics } from '#/data/queries/analytics'
import { ANALYTICS_PERIODS } from '#/lib/tokenAnalytics'

const periodSchema = z.object({
  period: z.enum(ANALYTICS_PERIODS).default('7d'),
})

export const tokenAnalyticsFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => periodSchema.parse(data ?? {}))
  .handler(async ({ data }) => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return tokenAnalytics(data.period)
  })
