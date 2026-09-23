import { getSupabase } from '#/data/server'
import { memoryListLaunches, memoryUpsertLaunches } from '#/data/memory'
import { isDemoLaunch, isLikelyRealMint } from '#/modules/index/demoLaunch'
import { upsertLaunches } from '#/modules/index/upsert'
import type { Launch, RawLaunch, Venue } from '#/data/types'

export type ResolvedLaunch = {
  id: string
  symbol: string
  name: string
  address: string
  venue: Venue
  chain: string
}

export type QueryKind = 'evm' | 'solana' | 'symbol'

export function classifyLaunchQuery(query: string): QueryKind | null {
  const q = query.trim()
  if (!q) return null
  if (/^0x[a-fA-F0-9]{40}$/i.test(q)) return 'evm'
  // Solana mint — base58, case-sensitive, not 0x
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) return 'solana'
  const sym = q.replace(/^\$/, '')
  if (/^[A-Za-z0-9]{2,24}$/.test(sym)) return 'symbol'
  return null
}

function toResolved(l: Launch): ResolvedLaunch {
  return {
    id: l.id,
    symbol: l.symbol,
    name: l.name,
    address: l.address,
    venue: l.venue,
    chain: l.chain,
  }
}

function addrKey(address: string, chainHint?: QueryKind | string): string {
  if (chainHint === 'solana' || (!address.startsWith('0x') && !address.startsWith('0X'))) {
    return address // base58 is case-sensitive
  }
  return address.toLowerCase()
}

/** All indexed launches matching CA (exact) or ticker (may be multi-chain). */
export async function resolveLaunchCandidates(
  query: string,
): Promise<ResolvedLaunch[]> {
  const q = query.trim()
  const kind = classifyLaunchQuery(q)
  if (!kind) return []

  const sb = getSupabase()
  let rows: Launch[] = []

  if (sb) {
    if (kind === 'evm') {
      const { data } = await sb
        .from('launches')
        .select('*')
        .ilike('address', q)
      rows = (data as Launch[]) ?? []
    } else if (kind === 'solana') {
      // Exact first (case-sensitive), then scan recent if casing differs in store
      const { data: exact } = await sb
        .from('launches')
        .select('*')
        .eq('address', q)
      rows = (exact as Launch[]) ?? []
      if (!rows.length) {
        const { data: recent } = await sb
          .from('launches')
          .select('*')
          .eq('chain', 'solana')
          .order('launched_at', { ascending: false })
          .limit(500)
        rows = ((recent as Launch[]) ?? []).filter((l) => l.address === q)
      }
    } else {
      const sym = q.replace(/^\$/, '')
      const { data } = await sb
        .from('launches')
        .select('*')
        .ilike('symbol', sym)
        .order('launched_at', { ascending: false })
        .limit(40)
      rows = (data as Launch[]) ?? []
    }
  } else {
    const all = memoryListLaunches()
    if (kind === 'evm') {
      const lower = q.toLowerCase()
      rows = all.filter((l) => l.address.toLowerCase() === lower)
    } else if (kind === 'solana') {
      rows = all.filter((l) => l.address === q)
    } else {
      const sym = q.replace(/^\$/, '').toUpperCase()
      rows = all.filter((l) => l.symbol.toUpperCase() === sym)
    }
  }

  return rows.filter((l) => !isDemoLaunch(l)).map(toResolved)
}

type DexPair = {
  chainId?: string
  pairCreatedAt?: number
  baseToken?: { address?: string; name?: string; symbol?: string }
}

/** Pull a missing CA from DexScreener and upsert into launches. */
export async function importLaunchFromDex(
  address: string,
): Promise<ResolvedLaunch | null> {
  const kind = classifyLaunchQuery(address)
  if (kind !== 'evm' && kind !== 'solana') return null

  const res = await fetch(
    `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`,
    { signal: AbortSignal.timeout(12000) },
  )
  if (!res.ok) return null
  const json = (await res.json()) as { pairs?: DexPair[] | null }
  const pairs = json.pairs ?? []
  if (!pairs.length) return null

  const want = addrKey(address, kind)
  const match = pairs.find((p) => {
    const a = p.baseToken?.address
    if (!a) return false
    return addrKey(a, kind) === want
  })
  const pair = match ?? pairs[0]
  if (!pair?.baseToken?.address) return null

  const chainId = (pair.chainId ?? '').toLowerCase()
  let venue: Venue
  let chain: string
  if (chainId === 'solana' || kind === 'solana') {
    venue = 'pumpfun'
    chain = 'solana'
  } else if (chainId === 'robinhood' || kind === 'evm') {
    venue = 'pons'
    chain = 'robinhood'
  } else {
    return null
  }

  // Refuse cross-chain wrong pick: Solana CA must land on solana
  if (kind === 'solana' && chain !== 'solana') return null
  if (kind === 'evm' && chain === 'solana') return null

  const base = pair.baseToken
  const tokenAddress = base?.address
  if (!tokenAddress) return null
  const raw: RawLaunch = {
    venue,
    chain,
    address: tokenAddress,
    name: (base.name || base.symbol || tokenAddress.slice(0, 8)).slice(0, 64),
    symbol: (base.symbol || base.name || 'UNK').slice(0, 16),
    uri: null,
    launched_at: pair.pairCreatedAt
      ? new Date(pair.pairCreatedAt).toISOString()
      : new Date().toISOString(),
    lifecycle_stage: 'launched',
  }

  if (!isLikelyRealMint(raw.address, raw.chain)) return null

  const saved = await upsertLaunches([raw])
  const row = saved[0]
  if (!row) {
    const mem = memoryUpsertLaunches([raw])[0]
    return mem ? toResolved(mem) : null
  }
  return toResolved(row)
}

/**
 * Resolve pin target: exact CA (import if needed), or ticker candidates.
 * Never silently picks Robinhood when Solana also matches a ticker.
 */
export async function resolveForPin(query: string): Promise<{
  kind: QueryKind | null
  candidates: ResolvedLaunch[]
}> {
  const kind = classifyLaunchQuery(query)
  if (!kind) return { kind: null, candidates: [] }

  let candidates = await resolveLaunchCandidates(query)

  if (!candidates.length && (kind === 'evm' || kind === 'solana')) {
    const imported = await importLaunchFromDex(query.trim())
    if (imported) candidates = [imported]
  }

  return { kind, candidates }
}
