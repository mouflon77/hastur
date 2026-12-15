/** Resolve Alchemy key from Worker secrets / process.env. Never log the value. */
export async function getAlchemyKey(): Promise<string | null> {
  try {
    const { getServerEnv } = await import('#/server/env.server')
    const fromEnv = await getServerEnv('ALCHEMY_API_KEY')
    if (fromEnv) return fromEnv
  } catch {
    /* outside Workers request context */
  }
  const fallback = process.env.ALCHEMY_API_KEY?.trim()
  return fallback || null
}

/** Read a Worker var or secret by name. Values are trimmed; empty means unset. */
async function readServerVar(name: string): Promise<string | null> {
  try {
    const { getServerEnv } = await import('#/server/env.server')
    const fromEnv = await getServerEnv(name)
    if (fromEnv) return fromEnv
  } catch {
    /* outside Workers request context */
  }
  const fallback = process.env[name]?.trim()
  return fallback || null
}

/** CoinGecko Pro key. Worker secret only. Never log the value. */
export async function getCoinGeckoKey(): Promise<string | null> {
  return readServerVar('COINGECKO_API_KEY')
}

/**
 * CoinGecko leads the cron price pass only while PRICE_PRIMARY_COINGECKO is
 * "true" and today (UTC) is on or before COINGECKO_VALID_UNTIL. A date that
 * does not parse fails closed. A missing date leaves the flag in charge.
 */
export async function coinGeckoPrimaryEnabled(now = Date.now()): Promise<boolean> {
  const flag = await readServerVar('PRICE_PRIMARY_COINGECKO')
  if (flag?.toLowerCase() !== 'true') return false
  const until = await readServerVar('COINGECKO_VALID_UNTIL')
  if (!until) return true
  const end = Date.parse(`${until}T23:59:59.999Z`)
  return Number.isFinite(end) && now <= end
}

export async function solanaRpcUrl(): Promise<string | null> {
  const key = await getAlchemyKey()
  if (!key) return null
  return `https://solana-mainnet.g.alchemy.com/v2/${key}`
}

export async function robinhoodRpcUrl(): Promise<string | null> {
  const key = await getAlchemyKey()
  if (!key) return null
  return `https://robinhood-mainnet.g.alchemy.com/v2/${key}`
}

/** Gap between eth_getLogs calls so a scan stays under the CU-per-second cap. */
const LOG_GAP_MS = 400
const nextLogAt = new Map<string, number>()

async function paceLogs(url: string) {
  let host = url
  try {
    host = new URL(url).host
  } catch {
    /* keep the raw url as the key */
  }
  const now = Date.now()
  const at = nextLogAt.get(host) ?? now
  nextLogAt.set(host, Math.max(at, now) + LOG_GAP_MS)
  const wait = at - now
  if (wait > 0) await sleep(wait)
}

export async function rpcCall<T>(
  url: string,
  method: string,
  params: unknown[],
  opts?: { retries?: number },
): Promise<T | null> {
  const retries = opts?.retries ?? (method === 'eth_getLogs' ? 4 : 2)
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      if (method === 'eth_getLogs') await paceLogs(url)
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(20000),
      })
      if (res.status === 429 && attempt < retries) {
        await sleep(1000 * 2 ** attempt)
        continue
      }
      if (!res.ok) {
        console.warn(`[alchemy] ${method} HTTP ${res.status}`)
        return null
      }
      const json = (await res.json()) as {
        result?: T
        error?: { code?: number; message?: string }
      }
      if (json.error) {
        const msg = json.error.message ?? ''
        // Block-range / rate limits sometimes show up as RPC errors.
        if (
          attempt < retries &&
          /rate limit|too many|exceed|block range|response size/i.test(msg)
        ) {
          await sleep(1000 * 2 ** attempt)
          continue
        }
        console.warn(
          `[alchemy] ${method} RPC error`,
          json.error.code ?? '',
          msg,
        )
        return null
      }
      return json.result ?? null
    } catch (err) {
      if (attempt < retries) {
        await sleep(400 * 2 ** attempt)
        continue
      }
      console.warn(
        `[alchemy] ${method} failed`,
        err instanceof Error ? err.message : err,
      )
      return null
    }
  }
  return null
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export const PUMPFUN_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'
export const PONS_V1_FACTORY = '0xA5aAb3F0c6EeadF30Ef1D3Eb997108E976351feB'
export const PONS_V2_FACTORY = '0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e'
export const PONS_V1_TOKEN_LAUNCHED =
  '0xdb51ea9ad51ab453a65a4cb7e60c3cb378c9501bb002609f8f97778fb6c4235a'
export const PONS_V2_TOKEN_LAUNCHED =
  '0x8d4aad4953d0ca700d468f3753aa14432d1b35b43ec6409f051fb6aa43a89607'
export const PONS_V2_POOL_GRADUATED =
  '0x0a44ef75df69c534f43cd6c1aa3ef8983065fe5fe79ef9e79f6494e6f258c259'
