import { isLikelyRealMint } from '#/modules/index/demoLaunch'

export type GeckoCandle = { t: number; price_usd: number }

const CANDLE_MS = 5 * 60_000

/**
 * 5-minute high/low from GeckoTerminal.
 * Called from the browser: the Worker IP is rate-limited (429) and the
 * token OHLCV route returns 401. Pool candles allow browser CORS.
 */
export async function fetchGeckoCandles(mint: string): Promise<GeckoCandle[]> {
  if (!isLikelyRealMint(mint, 'solana')) return []
  const pool = await geckoPoolAddress(mint)
  if (!pool) return []
  const url = new URL(
    `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/minute`,
  )
  url.searchParams.set('aggregate', '5')
  url.searchParams.set('limit', '288')
  url.searchParams.set('currency', 'usd')
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) return []
  const json = (await res.json()) as {
    data?: { attributes?: { ohlcv_list?: number[][] } }
  }
  return candlesToSamples(json.data?.attributes?.ohlcv_list ?? [])
}

async function geckoPoolAddress(mint: string): Promise<string | null> {
  const url = new URL(
    `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}/pools`,
  )
  url.searchParams.set('page', '1')
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) return null
  const json = (await res.json()) as {
    data?: Array<{ attributes?: { address?: string; reserve_in_usd?: string } }>
  }
  let best: { address: string; usd: number } | null = null
  for (const pool of json.data ?? []) {
    const address = pool.attributes?.address
    const usd = Number(pool.attributes?.reserve_in_usd ?? 0)
    if (!address) continue
    if (!best || usd > best.usd) best = { address, usd }
  }
  return best?.address ?? null
}

/** Up candles travel low → high. Down candles travel high → low. */
function candlesToSamples(rows: number[][]): GeckoCandle[] {
  const out: GeckoCandle[] = []
  for (const row of rows) {
    const ts = Number(row[0]) * 1000
    const open = Number(row[1])
    const high = Number(row[2])
    const low = Number(row[3])
    const close = Number(row[4])
    if (![ts, open, high, low, close].every((n) => Number.isFinite(n) && n > 0)) {
      continue
    }
    const up = close >= open
    const first = up ? low : high
    const second = up ? high : low
    out.push({ t: ts, price_usd: first })
    if (second !== first) {
      out.push({ t: ts + Math.floor(CANDLE_MS / 2), price_usd: second })
    }
    if (close !== second) {
      out.push({ t: ts + CANDLE_MS - 1, price_usd: close })
    }
  }
  return out.sort((a, b) => a.t - b.t)
}
