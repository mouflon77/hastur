import { isLikelyRealMint } from '#/modules/index/demoLaunch'

export type GeckoCandle = { t: number; price_usd: number }

export type GeckoSeries = {
  candles: GeckoCandle[]
  /** Current USD market cap from Gecko, not a historical series. */
  mcapUsd: number | null
}

const CANDLE_MS = 5 * 60_000
const EMPTY_SERIES: GeckoSeries = { candles: [], mcapUsd: null }

/**
 * 5-minute high/low from GeckoTerminal.
 * Called from the browser: the Worker IP is rate-limited (429) and the
 * token OHLCV route returns 401. Pool candles allow browser CORS.
 */
export async function fetchGeckoCandles(mint: string): Promise<GeckoSeries> {
  if (!isLikelyRealMint(mint, 'solana')) return EMPTY_SERIES
  const pool = await geckoPool(mint)
  if (!pool) return EMPTY_SERIES
  const mcapUsd = pool.mcapUsd ?? (await geckoTokenMcap(mint))
  const url = new URL(
    `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool.address}/ohlcv/minute`,
  )
  url.searchParams.set('aggregate', '5')
  url.searchParams.set('limit', '288')
  url.searchParams.set('currency', 'usd')
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) return { candles: [], mcapUsd }
  const json = (await res.json()) as {
    data?: { attributes?: { ohlcv_list?: number[][] } }
  }
  return {
    candles: candlesToSamples(json.data?.attributes?.ohlcv_list ?? []),
    mcapUsd,
  }
}

type PoolPick = { address: string; mcapUsd: number | null }

async function geckoPool(mint: string): Promise<PoolPick | null> {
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
    data?: Array<{
      attributes?: {
        address?: string
        reserve_in_usd?: string
        base_token_price_usd?: string
        market_cap_usd?: string | null
        fdv_usd?: string | null
      }
    }>
  }
  let best: { address: string; usd: number; mcapUsd: number | null } | null =
    null
  for (const pool of json.data ?? []) {
    const address = pool.attributes?.address
    const usd = Number(pool.attributes?.reserve_in_usd ?? 0)
    if (!address) continue
    if (!best || usd > best.usd) {
      best = {
        address,
        usd,
        mcapUsd: capUsd(pool.attributes),
      }
    }
  }
  return best ? { address: best.address, mcapUsd: best.mcapUsd } : null
}

/** Circulating cap when Gecko has it, otherwise FDV. */
function capUsd(
  attrs:
    | {
        base_token_price_usd?: string
        price_usd?: string
        market_cap_usd?: string | null
        fdv_usd?: string | null
        normalized_total_supply?: string
      }
    | undefined,
): number | null {
  if (!attrs) return null
  const mcap = Number(attrs.market_cap_usd)
  if (Number.isFinite(mcap) && mcap > 0) return mcap
  const fdv = Number(attrs.fdv_usd)
  if (Number.isFinite(fdv) && fdv > 0) return fdv
  const price = Number(attrs.base_token_price_usd ?? attrs.price_usd)
  const listed = Number(attrs.normalized_total_supply)
  if (Number.isFinite(price) && price > 0 && Number.isFinite(listed) && listed > 0) {
    return price * listed
  }
  return null
}

async function geckoTokenMcap(mint: string): Promise<number | null> {
  const res = await fetch(
    `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${mint}`,
    {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    },
  )
  if (!res.ok) return null
  const json = (await res.json()) as {
    data?: {
      attributes?: {
        price_usd?: string
        market_cap_usd?: string | null
        fdv_usd?: string | null
        normalized_total_supply?: string
      }
    }
  }
  return capUsd(json.data?.attributes)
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
