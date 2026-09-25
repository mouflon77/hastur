/**
 * Admin-only RapidAPI host probe for Settings.
 * Product ingest no longer pulls TikTok — this module is probe/status only.
 */

const DEFAULT_HOSTS = [
  'tiktok-creative-center-api.p.rapidapi.com',
  'tiktok-api23.p.rapidapi.com',
]

/** Hosts we recommend for admin diagnostics. */
export const TIKTOK_HOST_RECOMMENDATIONS = [
  {
    host: 'tiktok-creative-center-api.p.rapidapi.com',
    role: 'Creative Center (keywords / videos)',
    why: 'Lundehund Creative Center Pro. Trends endpoints may return upstream deprecated.',
    required: true,
  },
  {
    host: 'tiktok-api23.p.rapidapi.com',
    role: 'keyword discover / search',
    why: 'Same provider — real posts by keyword when Creative Center Trends are dead.',
    required: true,
  },
  {
    host: 'tiktok-most-trending-and-viral-content.p.rapidapi.com',
    role: 'viral / daily rise (optional)',
    why: 'Flai fastest-growing videos. Extra subscription.',
    required: false,
  },
] as const

export type TikTokHostStatus = {
  host: string
  role: string
  configured: boolean
  skipped: boolean
  ok: boolean
  status: number
  rows: number
  note: string
  remaining: number | null
  limit: number | null
  reset: string | null
  checkedAt: string
}

export function listTikTokHostsForAdmin(): Array<{
  host: string
  role: string
  configured: boolean
  skipped: boolean
}> {
  const configured = new Set(resolveHostsIncludingSkipped())
  const skipped = new Set(
    (process.env.RAPIDAPI_TIKTOK_SKIP ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  )
  const all = [
    ...TIKTOK_HOST_RECOMMENDATIONS.map((r) => r.host),
    ...[...configured].filter(
      (h) => !TIKTOK_HOST_RECOMMENDATIONS.some((r) => r.host === h),
    ),
  ]
  return [...new Set(all)].map((host) => {
    const rec = TIKTOK_HOST_RECOMMENDATIONS.find((r) => r.host === host)
    return {
      host,
      role: rec?.role ?? 'custom',
      configured: configured.has(host) || skipped.has(host.toLowerCase()),
      skipped: skipped.has(host.toLowerCase()),
    }
  })
}

function resolveHostsIncludingSkipped(): string[] {
  const multi = process.env.RAPIDAPI_TIKTOK_HOSTS?.trim()
  if (multi) {
    return [...new Set(multi.split(',').map((h) => h.trim()).filter(Boolean))]
  }
  const single = process.env.RAPIDAPI_TIKTOK_HOST?.trim()
  if (single) return [single]
  return [DEFAULT_HOSTS[0]!]
}

function probePath(host: string): string {
  if (host.includes('creative-center')) {
    return `/api/trending/keyword?page=1&limit=5&period=7&country=US`
  }
  if (host.includes('tiktok-most-trending')) {
    return `/video?sorting=rise&days=1&order=desc&skip=0`
  }
  if (host.includes('tiktok-api23') || host.includes('tikfly')) {
    return `/api/post/discover?keyword=DCA&page=1`
  }
  return `/feed/search?keywords=funny&count=5&region=US`
}

function isDeprecatedPayload(json: unknown): boolean {
  if (!json || typeof json !== 'object') return false
  const msg = String((json as { msg?: unknown }).msg ?? '').toLowerCase()
  return msg.includes('deprecated')
}

function extractRows(json: unknown): unknown[] {
  if (Array.isArray(json)) return json
  if (!json || typeof json !== 'object') return []
  const root = json as Record<string, unknown>
  const data = root.data
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>
    if (Array.isArray(d.stats) && d.stats.length) return d.stats
    for (const key of [
      'videos',
      'videoList',
      'itemList',
      'items',
      'list',
      'rows',
      'materials',
      'keywords',
    ]) {
      if (Array.isArray(d[key]) && (d[key] as unknown[]).length) {
        return d[key] as unknown[]
      }
    }
  }
  for (const key of ['stats', 'videos', 'itemList', 'items', 'list', 'rows']) {
    if (Array.isArray(root[key]) && (root[key] as unknown[]).length) {
      return root[key] as unknown[]
    }
  }
  return []
}

function countRows(json: unknown): number {
  if (Array.isArray(json)) return json.length
  if (!json || typeof json !== 'object') return 0
  const root = json as Record<string, unknown>
  const data = root.data as Record<string, unknown> | undefined
  if (data?.stats && Array.isArray(data.stats)) return data.stats.length
  if (data?.list && Array.isArray(data.list)) return data.list.length
  if (data?.materials && Array.isArray(data.materials)) return data.materials.length
  if (Array.isArray(data)) return data.length
  for (const k of [
    'videoList',
    'item_list',
    'itemList',
    'videos',
    'list',
    'hashtags',
    'materials',
    'keywords',
  ]) {
    if (Array.isArray(root[k])) return (root[k] as unknown[]).length
    if (data && Array.isArray(data[k])) return (data[k] as unknown[]).length
  }
  return extractRows(json).length
}

/** Live probe of each configured RapidAPI host (1 light call each). Admin only. */
export async function probeTikTokHosts(): Promise<{
  keyPresent: boolean
  hosts: TikTokHostStatus[]
}> {
  const key = process.env.RAPIDAPI_KEY?.trim()
  const listed = listTikTokHostsForAdmin()
  const checkedAt = new Date().toISOString()

  if (!key) {
    return {
      keyPresent: false,
      hosts: listed.map((h) => ({
        ...h,
        ok: false,
        status: 0,
        rows: 0,
        note: 'RAPIDAPI_KEY missing',
        remaining: null,
        limit: null,
        reset: null,
        checkedAt,
      })),
    }
  }

  const hosts: TikTokHostStatus[] = []
  for (const h of listed) {
    if (h.skipped) {
      hosts.push({
        ...h,
        ok: false,
        status: 0,
        rows: 0,
        note: 'Skipped via RAPIDAPI_TIKTOK_SKIP',
        remaining: null,
        limit: null,
        reset: null,
        checkedAt,
      })
      continue
    }
    if (!h.configured) {
      hosts.push({
        ...h,
        ok: false,
        status: 0,
        rows: 0,
        note: 'Not in RAPIDAPI_TIKTOK_HOSTS',
        remaining: null,
        limit: null,
        reset: null,
        checkedAt,
      })
      continue
    }

    const path = probePath(h.host)
    try {
      const res = await fetch(`https://${h.host}${path}`, {
        headers: {
          'x-rapidapi-key': key,
          'x-rapidapi-host': h.host,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15000),
      })
      const remaining = headerNum(res.headers, [
        'x-ratelimit-requests-remaining',
        'x-ratelimit-remaining',
        'x-rate-limit-remaining',
      ])
      const limit = headerNum(res.headers, [
        'x-ratelimit-requests-limit',
        'x-ratelimit-limit',
        'x-rate-limit-limit',
      ])
      const resetRaw =
        res.headers.get('x-ratelimit-requests-reset') ||
        res.headers.get('x-ratelimit-reset') ||
        null

      let rows = 0
      let note = res.statusText || `HTTP ${res.status}`
      if (res.status === 403) note = 'Not subscribed or forbidden'
      else if (res.status === 429) note = 'Rate limited / quota exhausted'
      else if (res.ok) {
        const json = await res.json().catch(() => null)
        if (json && isDeprecatedPayload(json)) {
          rows = 0
          note = 'Upstream deprecated (Trends)'
        } else {
          rows = json ? countRows(json) : 0
          if (rows === 0 && json && typeof json === 'object') {
            const data = (json as { data?: unknown }).data
            if (data && typeof data === 'object') {
              const mats = (data as { materials?: unknown }).materials
              if (Array.isArray(mats)) rows = mats.length
            }
          }
          note = rows > 0 ? `OK · ${rows} rows` : 'OK but empty payload'
        }
      } else {
        note = `HTTP ${res.status}`
      }

      const depleted =
        res.status === 429 || (remaining != null && limit != null && remaining <= 0)

      hosts.push({
        ...h,
        ok: res.ok && rows > 0 && !depleted,
        status: res.status,
        rows,
        note: depleted && res.ok ? 'Quota likely exhausted' : note,
        remaining,
        limit,
        reset: resetRaw,
        checkedAt,
      })
    } catch (e) {
      hosts.push({
        ...h,
        ok: false,
        status: 0,
        rows: 0,
        note: e instanceof Error ? e.message : 'request failed',
        remaining: null,
        limit: null,
        reset: null,
        checkedAt,
      })
    }
  }

  return { keyPresent: true, hosts }
}

function headerNum(headers: Headers, names: string[]): number | null {
  for (const n of names) {
    const v = headers.get(n)
    if (v == null || v === '') continue
    const num = Number(v)
    if (Number.isFinite(num)) return num
  }
  return null
}
