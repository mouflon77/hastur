import type { Launch, RawLaunch } from '#/data/types'
import { isDemoLaunch, isLikelyRealMint } from '#/modules/index/demoLaunch'

type DexPair = {
  baseToken?: { address?: string; name?: string; symbol?: string }
  quoteToken?: { address?: string; name?: string; symbol?: string }
}

/**
 * Enrich Solana / pump.fun launches with DexScreener name+symbol when decode
 * only yielded a stub ("Pump AbCd"). Free — no Alchemy.
 */
export async function enrichLaunchMetadata(
  launches: Array<Launch | RawLaunch>,
): Promise<Array<Launch | RawLaunch>> {
  const need = launches.filter((l) => {
    if (isDemoLaunch(l)) return false
    if (l.chain !== 'solana' && l.venue !== 'pumpfun') return false
    if (!isLikelyRealMint(l.address, 'solana')) return false
    return isStubName(l.name, l.symbol, l.address)
  })
  if (need.length === 0) return launches

  const byAddr = new Map<string, { name: string; symbol: string }>()
  // DexScreener allows comma-separated addresses (cap ~30)
  const chunkSize = 20
  for (let i = 0; i < need.length; i += chunkSize) {
    const chunk = need.slice(i, i + chunkSize)
    const addrs = chunk.map((l) => l.address).join(',')
    try {
      const res = await fetch(
        `https://api.dexscreener.com/latest/dex/tokens/${addrs}`,
        { signal: AbortSignal.timeout(12000) },
      )
      if (!res.ok) continue
      const json = (await res.json()) as { pairs?: DexPair[] | null }
      for (const pair of json.pairs ?? []) {
        const base = pair.baseToken
        if (!base?.address) continue
        const key = base.address.toLowerCase()
        if (byAddr.has(key)) continue
        if (base.name || base.symbol) {
          byAddr.set(key, {
            name: (base.name || base.symbol || 'Unknown').slice(0, 64),
            symbol: (base.symbol || base.name || 'UNK').slice(0, 16),
          })
        }
      }
    } catch {
      // keep stubs
    }
  }

  if (byAddr.size === 0) return launches

  return launches.map((l) => {
    const meta = byAddr.get(l.address.toLowerCase())
    if (!meta) return l
    return { ...l, name: meta.name, symbol: meta.symbol }
  })
}

function isStubName(name: string, symbol: string, address: string): boolean {
  const n = name.trim()
  const s = symbol.trim()
  if (/^pump\s+/i.test(n)) return true
  if (n.length <= 6 && address.toLowerCase().startsWith(n.toLowerCase())) {
    return true
  }
  if (s.length <= 4 && address.toUpperCase().startsWith(s.toUpperCase())) {
    return true
  }
  return false
}
