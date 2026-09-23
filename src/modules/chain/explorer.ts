import type { Launch } from '#/data/types'

export type LaunchExplorer = {
  /** Trading platform label (FOMO). */
  label: 'FOMO'
  url: string
}

/**
 * Open the coin on FOMO (trade UI) — Solana pump.fun mints and Robinhood/Pons.
 * Replaces block explorers so the CA goes straight to the trading platform.
 */
export function getLaunchExplorer(
  launch: Pick<Launch, 'address' | 'chain' | 'venue'>,
): LaunchExplorer | null {
  const address = launch.address?.trim()
  if (!address) return null

  if (launch.chain === 'solana' || launch.venue === 'pumpfun') {
    return {
      label: 'FOMO',
      url: `https://fomo.family/tokens/solana/${address}`,
    }
  }

  if (
    launch.chain === 'robinhood' ||
    launch.venue === 'pons' ||
    address.startsWith('0x')
  ) {
    return {
      label: 'FOMO',
      url: `https://fomo.family/tokens/robinhood/${address.toLowerCase()}`,
    }
  }

  return null
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}
