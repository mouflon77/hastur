import { getAlchemyKey, robinhoodRpcUrl, rpcCall, solanaRpcUrl } from '#/modules/chain/client'
import type { Launch } from '#/data/types'

export type PriceTick = {
  price_usd: number
  mcap_usd: number | null
}

type AlchemyNetwork = 'solana-mainnet' | 'robinhood-mainnet'

function networkFor(launch: Launch): AlchemyNetwork {
  if (launch.chain === 'solana' || launch.venue === 'pumpfun') {
    return 'solana-mainnet'
  }
  return 'robinhood-mainnet'
}

/** Alchemy Prices API with graceful empty fallback. */
export async function fetchLaunchPrice(launch: Launch): Promise<PriceTick | null> {
  const map = await fetchLaunchPrices([launch])
  return map.get(launch.id) ?? null
}

/**
 * Batch price lookups — one Alchemy request per network chunk instead of
 * one fetch per mint (keeps CF Worker subrequests under the invocation cap).
 */
export async function fetchLaunchPrices(
  launches: Launch[],
  chunkSize = 25,
): Promise<Map<string, PriceTick | null>> {
  const out = new Map<string, PriceTick | null>()
  if (!launches.length) return out

  const key = await getAlchemyKey()
  if (!key) {
    console.warn('[alchemy] prices skipped — ALCHEMY_API_KEY missing')
    for (const l of launches) out.set(l.id, null)
    return out
  }

  const byNetwork = new Map<AlchemyNetwork, Launch[]>()
  for (const l of launches) {
    const net = networkFor(l)
    const list = byNetwork.get(net) ?? []
    list.push(l)
    byNetwork.set(net, list)
  }

  const url = `https://api.g.alchemy.com/prices/v1/${key}/tokens/by-address`

  for (const [network, group] of byNetwork) {
    for (let i = 0; i < group.length; i += chunkSize) {
      const chunk = group.slice(i, i + chunkSize)
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            addresses: chunk.map((l) => ({
              network,
              address: l.address,
            })),
          }),
          signal: AbortSignal.timeout(15000),
        })
        if (!res.ok) {
          console.warn(`[alchemy] prices HTTP ${res.status} (${network})`)
          for (const l of chunk) out.set(l.id, null)
          continue
        }
        const json = (await res.json()) as {
          data?: Array<{
            address?: string
            prices?: Array<{ value?: string }>
          }>
        }
        const byAddr = new Map<string, number>()
        for (const row of json.data ?? []) {
          const addr = row.address?.toLowerCase()
          const value = Number(row.prices?.[0]?.value)
          if (addr && Number.isFinite(value) && value > 0) {
            byAddr.set(addr, value)
          }
        }
        for (const l of chunk) {
          const value = byAddr.get(l.address.toLowerCase())
          if (value == null || isStubPrice(l.address, value)) {
            out.set(l.id, null)
          } else {
            out.set(l.id, {
              price_usd: value,
              mcap_usd: value * 1_000_000_000,
            })
          }
        }
      } catch {
        for (const l of chunk) out.set(l.id, null)
      }
    }
  }

  return out
}

/** Old passes stored this stand-in when Alchemy had no price. It never moves, so it cannot show a drop. */
export function isStubPrice(address: string, price: number): boolean {
  const seed = [...address].reduce((n, c) => n + c.charCodeAt(0), 0)
  const stub = (seed % 900) / 1_000_000 + 0.000001
  return Math.abs(price - stub) < 1e-12
}

export async function pingChainRpcs(): Promise<{
  keyPresent: boolean
  solana: boolean
  robinhood: boolean
}> {
  const key = await getAlchemyKey()
  if (!key) {
    return { keyPresent: false, solana: false, robinhood: false }
  }
  const sol = await solanaRpcUrl()
  const rh = await robinhoodRpcUrl()
  const [s, r] = await Promise.all([
    sol ? rpcCall<string>(sol, 'getHealth', []) : Promise.resolve(null),
    rh ? rpcCall<string>(rh, 'eth_blockNumber', []) : Promise.resolve(null),
  ])
  return { keyPresent: true, solana: Boolean(s), robinhood: Boolean(r) }
}
