/**
 * Cloudflare Worker entry for Cron.
 * Full HTTP app is served via TanStack Start + Cloudflare adapter after deploy setup.
 *
 * - every 5 min  → social mention pass (no Alchemy)
 * - every 15 min → Alchemy chain pass (pump.fun + Pons + prices / ATH / dust)
 */
import { runChainPass } from '#/modules/index/chainPass'
import { runRefreshIndex } from '#/modules/index/refresh'

type ScheduledController = { cron: string }

export default {
  async scheduled(
    controller: ScheduledController,
    _env: unknown,
    _ctx: { waitUntil: (p: Promise<unknown>) => void },
  ) {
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
