import type { Launch, RawLaunch } from '#/data/types'
import { isDemoLaunch, isLikelyRealMint } from '#/modules/index/demoLaunch'

type DexPair = {
  chainId?: string
  baseToken?: { address?: string; name?: string; symbol?: string }
  quoteToken?: { address?: string; name?: string; symbol?: string }
}

/**
 * Enrich launches with DexScreener name+symbol when we only have stubs
 * ("Pump AbCd", "Pons 9796", hex ticker). Covers Solana + Robinhood/Pons.
 */
export async function enrichLaunchMetadata(
  launches: Array<Launch | RawLaunch>,
): Promise<Array<Launch | RawLaunch>> {
  const need = launches.filter((l) => {
    if (isDemoLaunch(l)) return false
    const chainOk =
      l.chain === 'solana' ||
      l.venue === 'pumpfun' ||
      l.chain === 'robinhood' ||
      l.venue === 'pons' ||
      l.address.startsWith('0x')
    if (!chainOk) return false
    if (!isLikelyRealMint(l.address, l.chain)) return false
    return isStubName(l.name, l.symbol, l.address)
  })
  if (need.length === 0) return launches

  const byAddr = new Map<string, { name: string; symbol: string }>()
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

/** True when name/symbol look like address-derived placeholders. */
export function isStubName(name: string, symbol: string, address: string): boolean {
  const n = name.trim()
  const s = symbol.trim()
  if (!n && !s) return true
  // "Pump AbCd" / "Pons 9796" — short hex/base58 slice after the prefix
  if (/^pump\s+[1-9a-z]{3,8}$/i.test(n)) return true
  if (/^pons\s+[0-9a-f]{3,8}$/i.test(n)) return true
  // Hex nibble stubs: "9796", "1E18"
  if (/^[0-9a-f]{3,8}$/i.test(s) && address.toLowerCase().includes(s.toLowerCase())) {
    return true
  }
  if (n.length <= 6 && address.toLowerCase().startsWith(n.toLowerCase())) {
    return true
  }
  if (s.length <= 4 && address.toUpperCase().startsWith(s.toUpperCase())) {
    return true
  }
  return false
}

/** Prefer a real ticker over an address stub when merging upserts. */
export function preferLaunchMeta(
  incoming: { name: string; symbol: string; address: string },
  existing: { name: string; symbol: string; address: string },
): { name: string; symbol: string } {
  const inStub = isStubName(incoming.name, incoming.symbol, incoming.address)
  const exStub = isStubName(existing.name, existing.symbol, existing.address)
  if (inStub && !exStub) {
    return { name: existing.name, symbol: existing.symbol }
  }
  return { name: incoming.name, symbol: incoming.symbol }
}

/**
 * UI label for unpaired / just-launched mints (no Dex ticker yet).
 * Still index them — enrich fills the real name once a pair appears.
 */
export function launchDisplayName(
  launch: Pick<{ name: string; symbol: string; address: string }, 'name' | 'symbol' | 'address'>,
): { title: string; ticker: string; unpaired: boolean } {
  if (!isStubName(launch.name, launch.symbol, launch.address)) {
    return { title: launch.name, ticker: launch.symbol, unpaired: false }
  }
  const short =
    launch.address.startsWith('0x') && launch.address.length >= 10
      ? `${launch.address.slice(0, 6)}…${launch.address.slice(-4)}`
      : launch.address.length > 12
        ? `${launch.address.slice(0, 4)}…${launch.address.slice(-4)}`
        : launch.address
  return { title: 'Just launched', ticker: short, unpaired: true }
}
