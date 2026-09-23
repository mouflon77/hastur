import type { Launch } from '#/data/types'

/** Demo / placeholder mints — never treat as live market data. */
export function isDemoLaunch(launch: Pick<Launch, 'address' | 'name' | 'symbol'>): boolean {
  const a = launch.address.toLowerCase()
  return (
    a.includes('demo') ||
    /^0xgonta/i.test(launch.address) ||
    /demomint/i.test(launch.address) ||
    /^DcaDemo/i.test(launch.address) ||
    /^AuraDemo/i.test(launch.address)
  )
}

export function isLikelyRealMint(address: string, chain: string): boolean {
  if (/demo/i.test(address)) return false
  if (chain === 'solana') return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
  if (chain === 'robinhood' || address.startsWith('0x')) {
    return /^0x[a-fA-F0-9]{40}$/.test(address)
  }
  return false
}
