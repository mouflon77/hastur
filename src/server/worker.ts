/**
 * Cloudflare Worker entry — HTTP (TanStack Start) + Cron.
 *
 * Free tier allows 3 cron expressions. Each one is a separate invocation
 * with its own CPU budget:
 *   * /5  posts (news and youtube alternate; X once an hour; Grok off)
 *   * /2  coins
 *   3,13,… scores
 */
import handler from '@tanstack/react-start/server-entry'
import { setDbOverride } from '#/data/db'
import { runAgent } from '#/modules/agents'
import { GROK_ENABLED, type AgentId } from '#/modules/agents/types'

type WorkerEnv = Env & {
  DB?: D1Database
}

type ScheduledController = { cron: string; scheduledTime?: number }

const ENV_KEYS = [
  'APP_NAME',
  'ALCHEMY_API_KEY',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'X_BEARER_TOKEN',
  'YOUTUBE_API_KEY',
  'XAI_API_KEY',
  'XAI_MODEL',
  'RAPIDAPI_KEY',
  'RAPIDAPI_TIKTOK_HOSTS',
  'RAPIDAPI_TIKTOK_HOST',
  'RAPIDAPI_TIKTOK_SKIP',
  'SUPER_ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'ADMIN_SESSION_SECRET',
  'RESEND_API_KEY',
  'RESEND_FROM',
] as const

const POSTS_CRON = '*/5 * * * *'
const COINS_CRON = '*/2 * * * *'
const SCORES_CRON = '3,13,23,33,43,53 * * * *'

/** Posts trigger: one source per fire. News and youtube still cannot share a run. */
export function agentForPosts(nowMs = Date.now()): AgentId {
  const epoch5 = Math.floor(nowMs / (5 * 60_000))
  if (GROK_ENABLED && epoch5 % 36 === 0) return 'grok'
  if (epoch5 % 12 === 0) return 'x'
  return epoch5 % 2 === 0 ? 'news' : 'youtube'
}

export function agentForCron(cron: string, nowMs = Date.now()): AgentId {
  if (cron === COINS_CRON) return 'chain'
  if (cron === SCORES_CRON) return 'score'
  if (cron === POSTS_CRON) return agentForPosts(nowMs)
  return agentForPosts(nowMs)
}

function applyWorkerEnv(env: WorkerEnv) {
  if (env.DB) setDbOverride(env.DB)

  try {
    for (const key of ENV_KEYS) {
      const v = (env as unknown as Record<string, unknown>)[key]
      if (typeof v === 'string' && v.length > 0) {
        process.env[key] = v
      }
    }
  } catch {
    /* process may be unavailable */
  }
}

export default {
  fetch(
    request: Request,
    env: WorkerEnv,
    _ctx: ExecutionContext,
  ): Response | Promise<Response> {
    applyWorkerEnv(env)
    return handler.fetch(request)
  },

  async scheduled(
    controller: ScheduledController,
    env: WorkerEnv,
    ctx: { waitUntil: (p: Promise<unknown>) => void },
  ) {
    applyWorkerEnv(env)

    const when =
      typeof controller.scheduledTime === 'number'
        ? controller.scheduledTime
        : Date.now()
    const agent = agentForCron(controller.cron, when)

    const job = (async () => {
      try {
        const r = await runAgent(agent, 'cron')
        console.log(
          `[cron:${agent}]`,
          `ok=${r.ok} fetched=${r.fetched} saved=${r.saved} narratives=${r.narratives}`,
          r.error ?? '',
        )
      } catch (e) {
        console.error('[cron] failed', agent, e)
        throw e
      }
    })()

    ctx.waitUntil(job)
    await job
  },
}
