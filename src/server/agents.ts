import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { listAgentRuns, listAgentRunsPage } from '#/data/queries/agentRuns'
import { runAgent } from '#/modules/agents'
import type { AgentId } from '#/modules/agents/types'
import {
  runRefreshIndex,
  type RefreshIndexResult,
} from '#/modules/index/refresh'

const emptyRefresh = (): RefreshIndexResult => ({
  signals: 0,
  launches: 0,
  narratives: 0,
  linked: 0,
  sources: { x: 0, news: 0, youtube: 0, pumpfun: 0, pons: 0 },
})

/** Manual Pulse refresh — news + youtube + x agents (no Grok, no chain). Admin only. */
export const refreshIndexFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    try {
      return await runRefreshIndex({ chain: false })
    } catch (e) {
      console.error('[refresh] index failed', e)
      return emptyRefresh()
    }
  },
)

/** Open-tab mention cadence — same as social agents without chain. Admin only. */
export const tickMentionsFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    try {
      return await runRefreshIndex({ chain: false })
    } catch (e) {
      console.error('[refresh] mention tick failed', e)
      return emptyRefresh()
    }
  },
)

/** Latest agent runs (Agents panel “last run” chips). */
export const listAgentRunsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return listAgentRuns(40)
  },
)

/** Paginated activity log — 20 per page. */
export const listAgentRunsPageFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => {
    if (data == null || data === undefined) {
      return { page: 1, pageSize: 20 }
    }
    return z
      .object({
        page: z.number().int().min(1).optional(),
        pageSize: z.number().int().min(1).max(50).optional(),
      })
      .parse(data)
  })
  .handler(async ({ data }) => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return listAgentRunsPage({
      page: data.page ?? 1,
      pageSize: data.pageSize ?? 20,
    })
  })

export const runAgentFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        agent: z.enum(['news', 'youtube', 'x', 'grok', 'chain']),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { requireAdminSession } = await import('#/server/auth.server')
    const session = await requireAdminSession()
    return runAgent(data.agent as AgentId, 'manual', {
      triggeredBy: session.email,
    })
  })
