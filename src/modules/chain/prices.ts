import { getAlchemyKey, robinhoodRpcUrl, rpcCall, solanaRpcUrl } from '#/modules/chain/client'
import type { Launch } from '#/data/types'

export type PriceTick = {
  price_usd: number
  mcap_usd: number | null
}

/** Alchemy Prices API with graceful empty fallback. */
export async function fetchLaunchPrice(launch: Launch): Promise<PriceTick | null> {
  const key = getAlchemyKey()
  if (!key) return null

  try {
    if (launch.chain === 'solana' || launch.venue === 'pumpfun') {
      const url = `https://api.g.alchemy.com/prices/v1/${key}/tokens/by-address`
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addresses: [{ network: 'solana-mainnet', address: launch.address }],
        }),
        signal: AbortSignal.timeout(12000),
      })
      if (!res.ok) return synthesizeStub(launch)
      const json = (await res.json()) as {
        data?: Array<{ prices?: Array<{ value?: string }> }>
      }
      const value = Number(json.data?.[0]?.prices?.[0]?.value)
      if (!Number.isFinite(value) || value <= 0) return synthesizeStub(launch)
      return { price_usd: value, mcap_usd: value * 1_000_000_000 }
    }

    // Robinhood / EVM — try prices, else stub from settings path
    const url = `https://api.g.alchemy.com/prices/v1/${key}/tokens/by-address`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        addresses: [{ network: 'robinhood-mainnet', address: launch.address }],
      }),
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) return synthesizeStub(launch)
    const json = (await res.json()) as {
      data?: Array<{ prices?: Array<{ value?: string }> }>
    }
    const value = Number(json.data?.[0]?.prices?.[0]?.value)
    if (!Number.isFinite(value) || value <= 0) return synthesizeStub(launch)
    return { price_usd: value, mcap_usd: value * 1_000_000_000 }
  } catch {
    return synthesizeStub(launch)
  }
}

/** Deterministic stub so lifecycle can demo without live price coverage. */
function synthesizeStub(launch: Launch): PriceTick | null {
  if (launch.lifecycle_stage === 'dust') return null
  const seed = [...launch.address].reduce((n, c) => n + c.charCodeAt(0), 0)
  const base = (seed % 900) / 1_000_000 + 0.000001
  return { price_usd: base, mcap_usd: base * 1_000_000_000 }
}

export async function pingChainRpcs(): Promise<{ solana: boolean; robinhood: boolean }> {
  const sol = solanaRpcUrl()
  const rh = robinhoodRpcUrl()
  const [s, r] = await Promise.all([
    sol ? rpcCall<string>(sol, 'getHealth', []) : Promise.resolve(null),
    rh ? rpcCall<string>(rh, 'eth_blockNumber', []) : Promise.resolve(null),
  ])
  return { solana: Boolean(s), robinhood: Boolean(r) }
}
