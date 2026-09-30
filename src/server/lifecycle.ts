import { createServerFn } from '@tanstack/react-start'
import { runLifecyclePass } from '#/modules/index/lifecycle'
import { runChainAgent } from '#/modules/agents/social'

function fromAgent(r: Awaited<ReturnType<typeof runChainAgent>>) {
  return {
    pumpfun: Number(r.detail?.pumpfun) || 0,
    pons: Number(r.detail?.pons) || 0,
    launches: r.saved,
    linked: r.narratives,
    graduated: Number(r.detail?.graduated) || 0,
    ticked: Number(r.detail?.ticked) || 0,
    dusted: Number(r.detail?.dusted) || 0,
  }
}

/**
 * Public open-tab cadence (Pulse). Worker cron uses runAgent('chain').
 */
export const tickChainPassFn = createServerFn({ method: 'POST' }).handler(
  async () => fromAgent(await runChainAgent('pulse_refresh')),
)

/** Settings: manual Alchemy chain pass (admin only). */
export const runChainPassFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    const session = await requireAdminSession()
    return fromAgent(
      await runChainAgent('manual', { triggeredBy: session.email }),
    )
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
