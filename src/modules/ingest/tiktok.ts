import { extractEntities, fetchTrendSeeds } from '#/modules/ingest/trends'
import type { RawSignal } from '#/data/types'

type TikTokVideo = Record<string, unknown>

const DEFAULT_HOSTS = [
  // Creative Center: Get Trending Keywords → Get Trending Videos by Keyword
  'tiktok-creative-center-api.p.rapidapi.com',
  // Same Lundehund provider — keyword discover when Creative Center Trends are deprecated upstream
  'tiktok-api23.p.rapidapi.com',
]

const LORE_SEED_KEYWORDS = [
  'DCA',
  'meme',
  'viral',
  'funny',
  'capybara',
  'aura',
]

/**
 * Fan-out across configured RapidAPI TikTok hosts.
 * Creative Center path: trending keywords → videos by keyword (NOT ads).
 *
 * DISABLED for now — Creative Center Trends return upstream `deprecated`,
 * and optional hosts (api23 / Flai) are not subscribed. Re-enable via
 * `TIKTOK_INGEST_ENABLED=1` once a working host is live.
 *
 * Env:
 *   TIKTOK_INGEST_ENABLED=1   (off by default)
 *   RAPIDAPI_KEY
 *   RAPIDAPI_TIKTOK_HOSTS=host1,host2,...  (preferred)
 *   RAPIDAPI_TIKTOK_HOST=single-host       (legacy fallback)
 */
export async function fetchTikTokSignals(): Promise<RawSignal[]> {
  const enabled =
    process.env.TIKTOK_INGEST_ENABLED === '1' ||
    process.env.TIKTOK_INGEST_ENABLED === 'true'
  if (!enabled) return []

  const key = process.env.RAPIDAPI_KEY?.trim()
  if (!key) return []

  const hosts = resolveHosts()
  if (!hosts.length) return []

  const seeds = await fetchTrendSeeds().catch(() => ['viral', 'meme', 'funny'])
  const keywords = mergeKeywords(seeds, LORE_SEED_KEYWORDS).slice(0, 6)

  const batches: RawSignal[][] = []
  for (const host of hosts) {
    try {
      batches.push(await fetchFromHost(host, key, keywords))
    } catch {
      batches.push([])
    }
  }

  return dedupeSignals(batches.flat()).slice(0, 40)
}

function mergeKeywords(a: string[], b: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const k of [...a, ...b]) {
    const t = k.trim()
    if (!t) continue
    const key = t.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  return out
}

function resolveHosts(): string[] {
  const multi = process.env.RAPIDAPI_TIKTOK_HOSTS?.trim()
  const raw = multi
    ? multi.split(',').map((h) => h.trim()).filter(Boolean)
    : process.env.RAPIDAPI_TIKTOK_HOST?.trim()
      ? [process.env.RAPIDAPI_TIKTOK_HOST.trim()]
      : [DEFAULT_HOSTS[0]!]

  // Optional: RAPIDAPI_TIKTOK_SKIP=host1,host2 when a plan is at 100% quota
  const skip = new Set(
    (process.env.RAPIDAPI_TIKTOK_SKIP ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  )
  return [...new Set(raw)].filter((h) => !skip.has(h.toLowerCase()))
}

async function fetchFromHost(
  host: string,
  key: string,
  keywords: string[],
): Promise<RawSignal[]> {
  if (host.includes('tiktok-creative-center')) {
    return fetchCreativeCenterKeywordVideos(host, key, keywords)
  }
  if (host.includes('tiktok-most-trending-and-viral-content')) {
    const videos = await fetchJsonLists(host, key, [
      `/video?sorting=rise&days=1&order=desc&skip=0`,
      `/video?sorting=rate&days=1&order=desc&skip=0`,
    ])
    return videos.slice(0, 12).map((v, i) => mapVideo(v, i, 'viral-rise'))
  }
  if (host.includes('tiktok-api23') || host.includes('tikfly')) {
    return fetchApi23KeywordVideos(host, key, keywords)
  }
  // Legacy scraper7-style
  const kw = keywords[0] ?? 'viral'
  const videos = await fetchJsonLists(host, key, [
    `/feed/search?keywords=${encodeURIComponent(kw)}&count=12&region=US`,
  ])
  return videos.slice(0, 12).map((v, i) => mapVideo(v, i, 'search'))
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms))
}

async function fetchJsonLists(
  host: string,
  key: string,
  paths: string[],
): Promise<TikTokVideo[]> {
  const out: TikTokVideo[] = []
  for (const path of paths) {
    const res = await fetch(`https://${host}${path}`, {
      headers: {
        'x-rapidapi-key': key,
        'x-rapidapi-host': host,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(18000),
    })
    if (res.status === 429) break
    if (res.status === 403) break
    if (!res.ok) continue
    const json = (await res.json()) as unknown
    const rows = extractRows(json)
    if (rows.length) out.push(...rows)
    if (out.length >= 20) break
  }
  return out
}

async function rapidGet(
  host: string,
  key: string,
  path: string,
): Promise<{ ok: boolean; status: number; json: unknown }> {
  const res = await fetch(`https://${host}${path}`, {
    headers: {
      'x-rapidapi-key': key,
      'x-rapidapi-host': host,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(18000),
  })
  if (res.status === 429 || res.status === 403) {
    return { ok: false, status: res.status, json: null }
  }
  if (!res.ok) return { ok: false, status: res.status, json: null }
  const json = (await res.json()) as unknown
  return { ok: true, status: res.status, json }
}

/**
 * Creative Center Pro — Get Trending Keywords → Get Trending Videos by Keyword.
 * Never uses Top Ads. If Trends return upstream `deprecated`, returns [] so api23 can fill.
 */
async function fetchCreativeCenterKeywordVideos(
  host: string,
  key: string,
  seedKeywords: string[],
): Promise<RawSignal[]> {
  const trending = await fetchTrendingKeywords(host, key)
  const keywords = mergeKeywords(trending, seedKeywords).slice(0, 5)
  if (!keywords.length) return []

  const out: RawSignal[] = []
  for (const keyword of keywords) {
    // Stay under Creative Center PRO 3 req/s
    await sleep(400)
    const videos = await fetchVideosByKeyword(host, key, keyword)
    if (!videos.length) continue
    for (let i = 0; i < videos.length && i < 8; i++) {
      out.push(mapVideo(videos[i]!, out.length + i, `kw:${keyword}`))
    }
    if (out.length >= 24) break
  }
  return out
}

async function fetchTrendingKeywords(
  host: string,
  key: string,
): Promise<string[]> {
  const path = `/api/trending/keyword?page=1&limit=20&period=7&country=US`
  const { ok, json } = await rapidGet(host, key, path)
  if (!ok || !json || isDeprecatedPayload(json)) return []
  return extractKeywordNames(json)
}

async function fetchVideosByKeyword(
  host: string,
  key: string,
  keyword: string,
): Promise<TikTokVideo[]> {
  const path =
    `/api/trending/keyword/posts?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(keyword)}`
  const { ok, json } = await rapidGet(host, key, path)
  if (!ok || !json || isDeprecatedPayload(json)) return []
  return extractRows(json)
}

/** Lundehund TikTok API23 — keyword discover + search (real video posts). */
async function fetchApi23KeywordVideos(
  host: string,
  key: string,
  keywords: string[],
): Promise<RawSignal[]> {
  const out: RawSignal[] = []
  for (const keyword of keywords.slice(0, 4)) {
    await sleep(350)
    const videos = await fetchJsonLists(host, key, [
      `/api/post/discover?keyword=${encodeURIComponent(keyword)}&page=1`,
      `/api/search/video?keyword=${encodeURIComponent(keyword)}&cursor=0&search_id=0`,
    ])
    for (let i = 0; i < videos.length && i < 8; i++) {
      out.push(mapVideo(videos[i]!, out.length + i, `discover:${keyword}`))
    }
    if (out.length >= 24) break
  }
  return out
}

function extractKeywordNames(json: unknown): string[] {
  const rows = extractKeywordRows(json)
  const names: string[] = []
  for (const row of rows) {
    const name = str(
      row.keyword,
      row.keyword_name,
      row.keywordName,
      row.name,
      row.title,
      row.query,
      row.text,
    )
    if (name) names.push(name)
  }
  return names
}

function extractKeywordRows(json: unknown): TikTokVideo[] {
  if (!json || typeof json !== 'object') return []
  const root = json as Record<string, unknown>
  const data = root.data
  if (Array.isArray(data)) return data as TikTokVideo[]
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>
    for (const k of [
      'list',
      'keywords',
      'keyword_list',
      'items',
      'rows',
      'materials',
    ]) {
      if (Array.isArray(d[k])) return d[k] as TikTokVideo[]
    }
  }
  for (const k of ['list', 'keywords', 'items']) {
    if (Array.isArray(root[k])) return root[k] as TikTokVideo[]
  }
  return extractRows(json)
}

function isDeprecatedPayload(json: unknown): boolean {
  if (!json || typeof json !== 'object') return false
  const msg = String((json as { msg?: unknown }).msg ?? '').toLowerCase()
  return msg.includes('deprecated')
}

function extractRows(json: unknown): TikTokVideo[] {
  if (Array.isArray(json)) return json as TikTokVideo[]
  if (!json || typeof json !== 'object') return []
  const root = json as Record<string, unknown>
  const data = root.data
  if (data && typeof data === 'object') {
    const d = data as Record<string, unknown>
    if (Array.isArray(d.stats) && d.stats.length) return d.stats as TikTokVideo[]
    for (const key of [
      'videos',
      'videoList',
      'itemList',
      'items',
      'list',
      'rows',
      'sounds',
      'soundList',
    ]) {
      if (Array.isArray(d[key]) && (d[key] as unknown[]).length) {
        return d[key] as TikTokVideo[]
      }
    }
  }
  for (const key of [
    'stats',
    'videos',
    'videoList',
    'itemList',
    'items',
    'item_list',
    'list',
    'rows',
  ]) {
    if (Array.isArray(root[key]) && (root[key] as unknown[]).length) {
      return root[key] as TikTokVideo[]
    }
  }
  return []
}

function num(...vals: unknown[]): number {
  for (const v of vals) {
    const n = typeof v === 'number' ? v : Number(String(v).replace(/[^\d.-]/g, ''))
    if (Number.isFinite(n) && n !== 0) return n
  }
  return 0
}

function str(...vals: unknown[]): string {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim()
    if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  }
  return ''
}

function mapVideo(v: TikTokVideo, i: number, lane: string): RawSignal {
  const body =
    str(
      v.videoTitle,
      v.title,
      v.desc,
      v.description,
      v.caption,
      v.text,
      v.musicTitle,
      v.stickerText,
    ) || `TikTok ${lane} ${i + 1}`

  const cleanBody = body.startsWith('[')
    ? body.replace(/[\[\]{}"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160) ||
      `TikTok ${lane} ${i + 1}`
    : body

  const id =
    str(v.videoId, v.video_id, v.musicId, v.id, v.aweme_id) || `tt-${lane}-${i}`

  const plays = num(v.playCount, v.play_count, v.totalPlayCount, v.views)
  const diggs = num(v.likes, v.digg_count, v.diggCount, v.heart)
  const rise = num(
    v.playCountDailyRise,
    v.playCountRise,
    v.rise,
    v.dailyRise,
    v.playRise,
  )
  const growth = num(v.playCountGrowth, v.growthRate, v.rate)
  const shares = num(v.shares, v.shareCount)
  const comments = num(v.commentsCount, v.comments, v.commentCount)

  const createdRaw = v.videoCreateTime ?? v.create_time ?? v.createTime ?? v.createdAt
  let occurred_at = new Date().toISOString()
  if (typeof createdRaw === 'string' && createdRaw) {
    const d = new Date(createdRaw)
    if (!Number.isNaN(d.getTime())) occurred_at = d.toISOString()
  } else if (typeof createdRaw === 'number' && createdRaw > 0) {
    occurred_at = new Date(
      createdRaw < 1e12 ? createdRaw * 1000 : createdRaw,
    ).toISOString()
  }

  const url =
    str(v.videoUrl, v.share_url, v.url, v.link) ||
    (id.match(/^\d+$/) ? `https://www.tiktok.com/@/video/${id}` : null)

  const engagement =
    lane === 'viral-rise'
      ? rise / 50 + growth * 20 + plays / 5000 + diggs / 10 + shares
      : plays / 1000 + diggs + comments / 5 + 30

  const author = str(v.authorName, v.user, v.authorUniqueId, v.authorId)
  const loc = str(v.locationCreated, v.country)
  // Keep lane in the body for badges; do NOT put it in entities or all
  // clips collapse into one Feed narrative.
  const tagged = `[${lane}] ${cleanBody}`
  const textForEntities = [cleanBody, author, loc].filter(Boolean).join(' ')
  const hashtags = [...cleanBody.matchAll(/#([\w\u00c0-\u024f]+)/g)].map((m) => m[1]!)

  return {
    source: 'tiktok',
    source_id: id,
    body: author ? `${tagged} (@${author})` : tagged,
    url,
    entities: [...new Set([...hashtags, ...extractEntities(textForEntities)])].slice(
      0,
      24,
    ),
    engagement,
    occurred_at,
  }
}

function dedupeSignals(signals: RawSignal[]): RawSignal[] {
  const seen = new Set<string>()
  const out: RawSignal[] = []
  for (const s of signals) {
    const key = `${s.source}:${s.source_id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out.sort((a, b) => (b.engagement ?? 0) - (a.engagement ?? 0))
}

/** Hosts we recommend. Creative Center keywords + api23 for real video posts. */
export const TIKTOK_HOST_RECOMMENDATIONS = [
  {
    host: 'tiktok-creative-center-api.p.rapidapi.com',
    role: 'trending keywords → videos by keyword',
    why: 'Get Trending Keywords + Get Trending Videos by Keyword. TikTok upstream may return deprecated — then api23 fills.',
    required: true,
  },
  {
    host: 'tiktok-api23.p.rapidapi.com',
    role: 'keyword discover / search videos (required while Trends deprecated)',
    why: 'Same Lundehund provider. Real TikTok posts by keyword when Creative Center Trends return deprecated.',
    required: true,
  },
  {
    host: 'tiktok-most-trending-and-viral-content.p.rapidapi.com',
    role: 'viral / daily rise (optional)',
    why: 'Fastest-growing already-tracked videos. Extra Flai subscription.',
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
  /** Remaining requests this period, if RapidAPI sent the header */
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

/** Like resolveHosts but includes skipped (for admin display). */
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
    // Get Trending Keywords — NOT ads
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
  ]) {
    if (Array.isArray(root[k])) return (root[k] as unknown[]).length
    if (data && Array.isArray(data[k])) return (data[k] as unknown[]).length
  }
  return extractRows(json).length
}

/** Live probe of each configured TikTok RapidAPI host (1 light call each). */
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
          note =
            'Upstream deprecated (Trends) — subscribe tiktok-api23 for keyword videos'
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

      // Treat 429 or remaining===0 as depleted even if HTTP looks odd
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