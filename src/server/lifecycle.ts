import { createServerFn } from '@tanstack/react-start'
import { runChainPass } from '#/modules/index/chainPass'
import { runLifecyclePass } from '#/modules/index/lifecycle'

/**
 * Public open-tab cadence (Pulse). Worker cron calls `runChainPass` directly.
 * Does not require admin — only indexes public market/lore data.
 */
export const tickChainPassFn = createServerFn({ method: 'POST' }).handler(
  async () => runChainPass(),
)

/** Settings: manual Alchemy chain pass (admin only). */
export const runChainPassFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return runChainPass()
  },
)

/** Lifecycle only (prices / ATH / dust) — Settings one-shot. */
export const runLifecycleFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return runLifecyclePass()
  },
)
