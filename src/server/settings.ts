import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getSettings, updateSettings } from '#/data/queries/pulse'

export const getSettingsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return getSettings()
  },
)

const settingsSchema = z.object({
  ath_multiple: z.number().positive().optional(),
  dust_drawdown_pct: z.number().min(1).max(99).optional(),
  dust_idle_hours: z.number().int().positive().optional(),
  dust_max_mcap_usd: z.number().positive().optional(),
  tick_interval_minutes: z.number().int().positive().optional(),
})

export const updateSettingsFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => settingsSchema.parse(data))
  .handler(async ({ data }) => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return updateSettings(data)
  })
