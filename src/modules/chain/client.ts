export function getAlchemyKey(): string | null {
  return process.env.ALCHEMY_API_KEY || null
}

export function solanaRpcUrl(): string | null {
  const key = getAlchemyKey()
  if (!key) return null
  return `https://solana-mainnet.g.alchemy.com/v2/${key}`
}

export function robinhoodRpcUrl(): string | null {
  const key = getAlchemyKey()
  if (!key) return null
  return `https://robinhood-mainnet.g.alchemy.com/v2/${key}`
}

export async function rpcCall<T>(
  url: string,
  method: string,
  params: unknown[],
): Promise<T | null> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(20000),
    })
    if (!res.ok) return null
    const json = (await res.json()) as { result?: T; error?: { message: string } }
    if (json.error) return null
    return json.result ?? null
  } catch {
    return null
  }
}

export const PUMPFUN_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'
export const PONS_V1_FACTORY = '0xA5aAb3F0c6EeadF30Ef1D3Eb997108E976351feB'
export const PONS_V2_FACTORY = '0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e'
export const PONS_V1_TOKEN_LAUNCHED =
  '0xdb51ea9ad51ab453a65a4cb7e60c3cb378c9501bb002609f8f97778fb6c4235a'
export const PONS_V2_TOKEN_LAUNCHED =
  '0x8d4aad4953d0ca700d468f3753aa14432d1b35b43ec6409f051fb6aa43a89607'
export const PONS_V2_POOL_GRADUATED =
  '0x0a44ef75df69c534f43cd6c1aa3ef8983065fe5fe79ef9e79f6494e6f258c259'
