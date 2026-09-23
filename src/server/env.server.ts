/**
 * Read Workers bindings / secrets per request.
 * Prefer `cloudflare:workers` env; fall back to process.env
 * (populated by worker.ts applyWorkerEnv + nodejs_compat_populate_process_env).
 */
import { env as cfEnv } from 'cloudflare:workers'

export async function getServerEnv(name: string): Promise<string | undefined> {
  try {
    const v = (cfEnv as unknown as Record<string, unknown>)[name]
    if (typeof v === 'string' && v.trim()) return v.trim()
  } catch {
    /* binding unavailable outside Workers request context */
  }

  try {
    const fromProcess = process.env[name]
    if (typeof fromProcess === 'string' && fromProcess.trim()) {
      return fromProcess.trim()
    }
  } catch {
    /* no process */
  }

  return undefined
}

/** Which known admin env keys are present (names only — never values). */
export async function adminEnvStatus(): Promise<{
  ADMIN_PASSWORD: boolean
  SUPER_ADMIN_EMAIL: boolean
  ADMIN_SESSION_SECRET: boolean
}> {
  return {
    ADMIN_PASSWORD: Boolean(await getServerEnv('ADMIN_PASSWORD')),
    SUPER_ADMIN_EMAIL: Boolean(await getServerEnv('SUPER_ADMIN_EMAIL')),
    ADMIN_SESSION_SECRET: Boolean(await getServerEnv('ADMIN_SESSION_SECRET')),
  }
}
