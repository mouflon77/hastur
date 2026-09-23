import type { Launch } from '#/data/types'

export type LaunchExplorer = {
  label: 'Solscan' | 'Robinscan'
  url: string
}

/** Explorer link for a launch CA — Solscan (Solana) or Robinscan (Robinhood). */
export function getLaunchExplorer(
  launch: Pick<Launch, 'address' | 'chain' | 'venue'>,
): LaunchExplorer | null {
  const address = launch.address?.trim()
  if (!address) return null

  if (launch.chain === 'solana' || launch.venue === 'pumpfun') {
    return {
      label: 'Solscan',
      url: `https://solscan.io/token/${address}`,
    }
  }

  if (
    launch.chain === 'robinhood' ||
    launch.venue === 'pons' ||
    address.startsWith('0x')
  ) {
    // Prefer /address — /token 404s until Robinscan indexes the ERC-20.
    return {
      label: 'Robinscan',
      url: `https://robinscan.io/address/${address.toLowerCase()}`,
    }
  }

  return null
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
