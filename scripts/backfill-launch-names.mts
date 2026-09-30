/**
 * Backfill stub Pons/Pump names from DexScreener into remote D1.
 *   npx tsx --tsconfig tsconfig.json scripts/backfill-launch-names.mts
 */
import { execFileSync } from 'node:child_process'

type Row = { id: string; name: string; symbol: string; address: string; venue: string }

function d1Json(sql: string): Row[] {
  const out = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'hastur-db', '--remote', '--json', '--command', sql],
    { encoding: 'utf8' },
  )
  const parsed = JSON.parse(out) as Array<{ results?: Row[] }>
  return parsed[0]?.results ?? []
}

function isStub(name: string, symbol: string, address: string): boolean {
  const n = name.trim()
  const s = symbol.trim()
  if (/^pump\s+/i.test(n) || /^pons\s+/i.test(n)) return true
  if (/^[0-9a-f]{3,8}$/i.test(s) && address.toLowerCase().includes(s.toLowerCase())) {
    return true
  }
  return false
}

const rows = d1Json(
  `SELECT id, name, symbol, address, venue FROM launches WHERE venue IN ('pons','pumpfun')`,
)
const stubs = rows.filter((r) => isStub(r.name, r.symbol, r.address))
console.log(`stubs=${stubs.length} / launches=${rows.length}`)

for (let i = 0; i < stubs.length; i += 20) {
  const chunk = stubs.slice(i, i + 20)
  const addrs = chunk.map((r) => r.address).join(',')
  const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${addrs}`, {
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    console.log('dex fail', res.status)
    continue
  }
  const json = (await res.json()) as {
    pairs?: Array<{
      baseToken?: { address?: string; name?: string; symbol?: string }
    }> | null
  }
  const byAddr = new Map<string, { name: string; symbol: string }>()
  for (const pair of json.pairs ?? []) {
    const base = pair.baseToken
    if (!base?.address || !(base.name || base.symbol)) continue
    const key = base.address.toLowerCase()
    if (byAddr.has(key)) continue
    byAddr.set(key, {
      name: (base.name || base.symbol || '').slice(0, 64),
      symbol: (base.symbol || base.name || '').slice(0, 16),
    })
  }

  for (const row of chunk) {
    const meta = byAddr.get(row.address.toLowerCase())
    if (!meta) {
      console.log('no dex', row.symbol, row.address)
      continue
    }
    const name = meta.name.replace(/'/g, "''")
    const symbol = meta.symbol.replace(/'/g, "''")
    d1Json(
      `UPDATE launches SET name = '${name}', symbol = '${symbol}' WHERE id = '${row.id}'`,
    )
    console.log(`fixed ${row.symbol} → ${meta.symbol} (${meta.name})`)
  }
}
