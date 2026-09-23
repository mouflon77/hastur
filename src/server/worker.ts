/**
 * Cloudflare Worker entry — HTTP (TanStack Start) + Cron.
 *
 * - every 5 min  → social mention pass (no Alchemy)
 * - every 15 min → Alchemy chain pass (pump.fun + Pons + prices / ATH / dust)
 */
import handler from '@tanstack/react-start/server-entry'
import { setDbOverride } from '#/data/db'
import { runChainPass } from '#/modules/index/chainPass'
import { runRefreshIndex } from '#/modules/index/refresh'

type CronEnv = {
  DB?: D1Database
}

type ScheduledController = { cron: string }

export default {
  fetch(request: Request) {
    return handler.fetch(request)
  },

  async scheduled(
    controller: ScheduledController,
    env: CronEnv,
    _ctx: { waitUntil: (p: Promise<unknown>) => void },
  ) {
    if (env.DB) setDbOverride(env.DB)

    const cron = controller.cron ?? ''
    if (cron === '*/5 * * * *' || cron.includes('*/5')) {
      await runRefreshIndex({ chain: false })
    }
    if (cron === '*/15 * * * *' || cron.includes('*/15')) {
      await runChainPass()
    }
    if (!cron) {
      await runRefreshIndex({ chain: false })
    }
  },
}
