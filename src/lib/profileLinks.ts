/** Validate pump.fun / FOMO / Pons profile URLs for early-access review. */

export type ProfileLinks = {
  pumpfun_url: string | null
  fomo_url: string | null
  pons_url: string | null
}

function parseHttpsUrl(raw: string): URL | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url
  } catch {
    return null
  }
}

function hostEndsWith(host: string, suffix: string): boolean {
  const h = host.toLowerCase()
  const s = suffix.toLowerCase()
  return h === s || h.endsWith(`.${s}`)
}

function pathHasSegment(pathname: string, segment: string): boolean {
  return pathname
    .toLowerCase()
    .split('/')
    .filter(Boolean)
    .includes(segment.toLowerCase())
}

export function normalizePumpfunProfileUrl(raw: string): string | null {
  const url = parseHttpsUrl(raw)
  if (!url) return null
  if (!hostEndsWith(url.hostname, 'pump.fun')) return null
  if (!pathHasSegment(url.pathname, 'profile')) return null
  const rest = url.pathname.replace(/^\/+|\/+$/g, '').split('/')
  if (rest.length < 2 || rest[0] !== 'profile' || !rest[1]) return null
  return `https://pump.fun/profile/${rest[1]}`
}

export function normalizeFomoProfileUrl(raw: string): string | null {
  const url = parseHttpsUrl(raw)
  if (!url) return null
  if (!hostEndsWith(url.hostname, 'fomo.family')) return null
  if (!pathHasSegment(url.pathname, 'profile')) return null
  const rest = url.pathname.replace(/^\/+|\/+$/g, '').split('/')
  if (rest.length < 2 || rest[0] !== 'profile' || !rest[1]) return null
  return `https://fomo.family/profile/${rest[1]}`
}

export function normalizePonsProfileUrl(raw: string): string | null {
  const url = parseHttpsUrl(raw)
  if (!url) return null
  const host = url.hostname.toLowerCase()
  const looksPons =
    host.includes('pons') ||
    hostEndsWith(host, 'wpizza.fun') ||
    hostEndsWith(host, 'pons.xyz')
  if (!looksPons) return null
  const path = url.pathname.toLowerCase()
  if (
    !pathHasSegment(path, 'profile') &&
    !pathHasSegment(path, 'traders') &&
    !pathHasSegment(path, 'trader') &&
    !pathHasSegment(path, 'user')
  ) {
    return null
  }
  const rest = url.pathname.replace(/^\/+|\/+$/g, '')
  if (!rest.includes('/')) return null
  return `${url.protocol}//${url.hostname}/${rest}`
}

/** Empty string → null. Non-empty must normalize or throw. */
export function parseProfileLinksInput(input: {
  pumpfun_url?: string | null
  fomo_url?: string | null
  pons_url?: string | null
}): ProfileLinks {
  const pumpRaw = (input.pumpfun_url ?? '').trim()
  const fomoRaw = (input.fomo_url ?? '').trim()
  const ponsRaw = (input.pons_url ?? '').trim()

  const pumpfun_url = pumpRaw
    ? normalizePumpfunProfileUrl(pumpRaw)
    : null
  if (pumpRaw && !pumpfun_url) {
    throw new Error('Pump.fun link must look like https://pump.fun/profile/…')
  }

  const fomo_url = fomoRaw ? normalizeFomoProfileUrl(fomoRaw) : null
  if (fomoRaw && !fomo_url) {
    throw new Error('FOMO link must look like https://fomo.family/profile/…')
  }

  const pons_url = ponsRaw ? normalizePonsProfileUrl(ponsRaw) : null
  if (ponsRaw && !pons_url) {
    throw new Error(
      'Pons link must be a profile/trader URL (not just the homepage)',
    )
  }

  if (!pumpfun_url && !fomo_url && !pons_url) {
    throw new Error(
      'Add at least one profile link: Pump.fun, FOMO, or Pons',
    )
  }

  return { pumpfun_url, fomo_url, pons_url }
}
