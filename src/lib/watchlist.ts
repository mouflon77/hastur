/** Optional cookies: watch list and return-visit days. Session stays separate. */

const CONSENT = 'hastur_cookie_ok'
const PREFS = 'hastur_cookie_prefs'
const WATCH = 'hastur_watch'
const RETURN = 'hastur_return'
const DECLINED = 'hastur_cookie_no'
const MAX = 40
const YEAR = 60 * 60 * 24 * 365

export type CookieChoice = 'unknown' | 'yes' | 'no'

export type CookiePrefs = {
  watch: boolean
  returns: boolean
}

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

export function readCookiePrefs(): CookiePrefs | null {
  if (typeof document === 'undefined') return null
  if (readCookie(CONSENT) === '1') {
    const raw = readCookie(PREFS)
    if (!raw || raw.length < 2) return { watch: true, returns: true }
    return { watch: raw[0] === '1', returns: raw[1] === '1' }
  }
  try {
    if (sessionStorage.getItem(DECLINED) === '1') {
      return { watch: false, returns: false }
    }
  } catch {
    /* private mode */
  }
  return null
}

export function readCookieChoice(): CookieChoice {
  const prefs = readCookiePrefs()
  if (!prefs) return 'unknown'
  return prefs.watch ? 'yes' : 'no'
}

export function saveCookiePrefs(prefs: CookiePrefs) {
  if (!prefs.watch && !prefs.returns) {
    declineCookies()
    return
  }
  writeCookie(CONSENT, '1', YEAR)
  writeCookie(PREFS, `${prefs.watch ? '1' : '0'}${prefs.returns ? '1' : '0'}`, YEAR)
  if (!prefs.watch) clearCookie(WATCH)
  if (!prefs.returns) clearCookie(RETURN)
  try {
    sessionStorage.removeItem(DECLINED)
  } catch {
    /* ignore */
  }
}

export function acceptCookies() {
  saveCookiePrefs({ watch: true, returns: true })
}

export function declineCookies() {
  clearCookie(CONSENT)
  clearCookie(PREFS)
  clearCookie(WATCH)
  clearCookie(RETURN)
  try {
    sessionStorage.setItem(DECLINED, '1')
  } catch {
    /* ignore */
  }
}

function utcDay(): string {
  return new Date().toISOString().slice(0, 10)
}

export function readReturnDays(): string[] {
  const raw = readCookie(RETURN)
  if (!raw) return []
  return [
    ...new Set(
      raw
        .split(',')
        .map((day) => day.trim())
        .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)),
    ),
  ].slice(-60)
}

/** Adds today when return visits are allowed. Returns the days to sync, or []. */
export function rememberReturnDay(): string[] {
  const prefs = readCookiePrefs()
  if (!prefs?.returns) return []
  const today = utcDay()
  const days = readReturnDays()
  if (!days.includes(today)) days.push(today)
  writeCookie(RETURN, days.slice(-60).join(','), YEAR)
  return days.slice(-60)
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
