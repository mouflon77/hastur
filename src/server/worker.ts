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

type WorkerEnv = Env & {
  DB?: D1Database
}

type ScheduledController = { cron: string }

/** String secret / var names we expect on the Worker. */
const ENV_KEYS = [
  'APP_NAME',
  'ALCHEMY_API_KEY',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'X_BEARER_TOKEN',
  'RAPIDAPI_KEY',
  'RAPIDAPI_TIKTOK_HOSTS',
  'RAPIDAPI_TIKTOK_HOST',
  'RAPIDAPI_TIKTOK_SKIP',
  'TIKTOK_INGEST_ENABLED',
  'SUPER_ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'ADMIN_SESSION_SECRET',
] as const

/**
 * Bind D1 + mirror secrets onto process.env for this request.
 * `cloudflare:workers` env should already work; process.env mirror covers
 * code paths that only read process.env (and older populate quirks).
 */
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
    /* process may be unavailable in exotic runtimes */
  }
}

function isSocialCron(cron: string): boolean {
  // Exact match only — never use includes('*/5') (ambiguous with other schedules).
  return cron === '*/5 * * * *'
}

function isChainCron(cron: string): boolean {
  return cron === '*/15 * * * *'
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

    const cron = controller.cron ?? ''
    const job = (async () => {
      try {
        if (isSocialCron(cron) || !cron) {
          await runRefreshIndex({ chain: false })
        }
        if (isChainCron(cron)) {
          const r = await runChainPass()
          console.log(
            '[cron:chain]',
            `launches=${r.launches} ticked=${r.ticked} pump=${r.pumpfun} pons=${r.pons}`,
          )
        }
      } catch (e) {
        console.error('[cron] failed', cron, e)
        throw e
      }
    })()

    // Keep the isolate alive for the full Alchemy pass (can exceed default wall budget).
    ctx.waitUntil(job)
    await job
  },
}
