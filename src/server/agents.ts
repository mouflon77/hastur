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

/** Kept for older open tabs. Ingest runs on the cron, not on a page timer. */
export const tickMentionsFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return emptyRefresh()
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
        agent: z
          .enum([
            '',
            'news',
            'reddit',
            'youtube',
            'x',
            'grok',
            'chain',
            'score',
            'match',
          ])
          .optional(),
        when: z.string().max(80).optional(),
        tzOffsetMinutes: z.number().int().min(-840).max(840).optional(),
      })
      .parse(data)
  })
  .handler(async ({ data }) => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return listAgentRunsPage({
      page: data.page ?? 1,
      pageSize: data.pageSize ?? 20,
      agent: data.agent,
      when: data.when,
      tzOffsetMinutes: data.tzOffsetMinutes,
    })
  })

export const runAgentFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        agent: z.enum([
          'news',
          'reddit',
          'youtube',
          'x',
          'grok',
          'chain',
          'score',
        ]),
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
