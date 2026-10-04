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
 * Kept for older open tabs. Chain ingest runs on the cron, not on a page timer.
 */
export const tickChainPassFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return {
      pumpfun: 0,
      pons: 0,
      launches: 0,
      linked: 0,
      graduated: 0,
      ticked: 0,
      dusted: 0,
    }
  },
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
