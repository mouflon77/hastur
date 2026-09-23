/**
 * Read Workers bindings / secrets. Prefer `cloudflare:workers` env;
 * fall back to process.env (local .env / nodejs_compat).
 *
 * Secrets in the Cloudflare dashboard are correct — do not use plaintext Variables
 * for ADMIN_PASSWORD / API keys.
 */
export async function getServerEnv(name: string): Promise<string | undefined> {
  try {
    const { env } = await import('cloudflare:workers')
    const v = (env as unknown as Record<string, unknown>)[name]
    if (typeof v === 'string' && v.trim()) return v.trim()
  } catch {
    /* not in Workers runtime */
  }
  const fromProcess = process.env[name]
  if (typeof fromProcess === 'string' && fromProcess.trim()) {
    return fromProcess.trim()
  }
  return undefined
}

export function getServerEnvSync(name: string): string | undefined {
  const fromProcess = process.env[name]
  if (typeof fromProcess === 'string' && fromProcess.trim()) {
    return fromProcess.trim()
  }
  return undefined
}
