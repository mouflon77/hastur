/** Watch list lives in a first-party cookie after the visitor accepts. */

const CONSENT = 'hastur_cookie_ok'
const WATCH = 'hastur_watch'
const DECLINED = 'hastur_cookie_no'
const MAX = 40
const YEAR = 60 * 60 * 24 * 365

export type CookieChoice = 'unknown' | 'yes' | 'no'

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const parts = document.cookie.split(';')
  for (const part of parts) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

function writeCookie(name: string, value: string, maxAge: number) {
  const secure =
    typeof location !== 'undefined' && location.protocol === 'https:'
      ? '; Secure'
      : ''
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`
}

function clearCookie(name: string) {
  document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`
}

export function readCookieChoice(): CookieChoice {
  if (typeof document === 'undefined') return 'unknown'
  if (readCookie(CONSENT) === '1') return 'yes'
  try {
    if (sessionStorage.getItem(DECLINED) === '1') return 'no'
  } catch {
    /* private mode */
  }
  return 'unknown'
}

export function acceptCookies() {
  writeCookie(CONSENT, '1', YEAR)
  try {
    sessionStorage.removeItem(DECLINED)
  } catch {
    /* ignore */
  }
}

export function declineCookies() {
  clearCookie(CONSENT)
  clearCookie(WATCH)
  try {
    sessionStorage.setItem(DECLINED, '1')
  } catch {
    /* ignore */
  }
}

export function readWatchIds(): string[] {
  const raw = readCookie(WATCH)
  if (!raw) return []
  const ids = raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
  return [...new Set(ids)].slice(0, MAX)
}

export function writeWatchIds(ids: string[]) {
  const clean = [...new Set(ids)]
    .filter((id) => /^[0-9a-f-]{36}$/i.test(id))
    .slice(0, MAX)
  if (!clean.length) {
    clearCookie(WATCH)
    return
  }
  writeCookie(WATCH, clean.join(','), YEAR)
}

export function toggleWatchId(ids: string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id)
  return [id, ...ids].slice(0, MAX)
}
