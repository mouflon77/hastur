/**
 * Password hashing for allowlisted accounts. Server-only.
 * PBKDF2-SHA256 so the Worker does not need a native crypto package.
 */

const ITERATIONS = 100_000

function bytesToB64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

function b64ToBytes(value: string): Uint8Array {
  const bin = atob(value)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function pbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: salt as BufferSource,
      iterations,
    },
    key,
    256,
  )
  return new Uint8Array(bits)
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let out = 0
  for (let i = 0; i < a.length; i++) out |= a[i]! ^ b[i]!
  return out === 0
}

export function assertPasswordLength(password: string): void {
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters')
  }
  if (password.length > 200) {
    throw new Error('Password is too long')
  }
}

export async function hashPassword(password: string): Promise<string> {
  assertPasswordLength(password)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await pbkdf2(password, salt, ITERATIONS)
  return `pbkdf2:${ITERATIONS}:${bytesToB64(salt)}:${bytesToB64(hash)}`
}

export async function verifyPassword(
  password: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!stored) return false
  const [kind, iterRaw, saltB64, hashB64] = stored.split(':')
  const iterations = Number(iterRaw)
  if (kind !== 'pbkdf2' || !saltB64 || !hashB64 || !Number.isFinite(iterations)) {
    return false
  }
  const actual = await pbkdf2(password, b64ToBytes(saltB64), iterations)
  return timingSafeEqual(actual, b64ToBytes(hashB64))
}

export async function hashResetToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  )
  return bytesToB64(new Uint8Array(digest))
}

export function newResetToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
