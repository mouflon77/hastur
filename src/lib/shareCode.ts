const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

/** Public story address. Letters and digits only, no lookalike characters. */
export function newShareCode(length = 8): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let out = ''
  for (const byte of bytes) out += ALPHABET[byte % ALPHABET.length]
  return out
}

export function isShareCode(value: string): boolean {
  return /^[a-z0-9]{8}$/.test(value)
}
