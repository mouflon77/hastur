/**
 * Cloudflare Worker entry — HTTP (TanStack Start) + Cron.
 *
 * Free-tier Workers allow at most 3 cron expressions per script.
 * We use ONE schedule (every 5 minutes) and pick the agent from UTC time so each
 * run stays a single-agent invocation (own budget) without multiple triggers.
 *
 * Rotation every 5m: news → youtube → chain; X once / hour; Grok every ~3h.
 */
import handler from '@tanstack/react-start/server-entry'
import { setDbOverride } from '#/data/db'
import { runAgent } from '#/modules/agents'
import type { AgentId } from '#/modules/agents/types'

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
] as const

/** Frequent agents — X is scheduled separately (1 search / hour budget). */
const ROTATE: AgentId[] = ['news', 'youtube', 'chain']

/** One tick every 5 minutes → which agent to run. */
export function agentForTick(nowMs = Date.now()): AgentId {
  const epoch5 = Math.floor(nowMs / (5 * 60_000))
  // Every 36 ticks ≈ 3 hours → Grok discovery.
  if (epoch5 % 36 === 0) return 'grok'
  // Every 12 ticks = 60 minutes → one X Recent Search call.
  if (epoch5 % 12 === 0) return 'x'
  return ROTATE[epoch5 % ROTATE.length]!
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
    const agent = agentForTick(when)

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
