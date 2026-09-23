/**
 * Probe RapidAPI TikTok hosts — shapes only, no secrets printed.
 *   npx tsx --tsconfig tsconfig.json scripts/probe-tiktok-viral.mts
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

function loadEnv() {
  for (const name of ['.env', '.env.local']) {
    const path = resolve(process.cwd(), name)
    if (!existsSync(path)) continue
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      const eq = t.indexOf('=')
      if (eq < 1) continue
      const k = t.slice(0, eq).trim()
      const v = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
      if (!process.env[k]) process.env[k] = v
    }
  }
}

function shape(v: unknown, d = 0): unknown {
  if (d > 3) return '...'
  if (v == null) return v
  if (Array.isArray(v)) {
    return { _arr: v.length, sample: v[0] ? shape(v[0], d + 1) : null }
  }
  if (typeof v === 'object') {
    const o: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as object).slice(0, 14)) {
      o[k] = shape(val, d + 1)
    }
    return o
  }
  if (typeof v === 'string') return v.slice(0, 100)
  return v
}

loadEnv()
const key = process.env.RAPIDAPI_KEY
if (!key) {
  console.error('RAPIDAPI_KEY missing')
  process.exit(1)
}

const probes: Array<{ host: string; paths: string[] }> = [
  {
    host: 'tiktok-creative-center-api.p.rapidapi.com',
    paths: [
      '/api/trending/ads?page=1&order_by=ctr&limit=3&country=US&period=7',
      '/api/trending/hashtag?page=1&limit=3&period=7&country=US&sort_by=popular',
      '/api/top_ads/v2/search?page=1&limit=3&period=30&country=US&order_by=for_you',
    ],
  },
  {
    host: 'tiktok-most-trending-and-viral-content.p.rapidapi.com',
    paths: [
      '/video?sorting=rise&days=1&order=desc&skip=0',
      '/video?sorting=rate&days=1&order=desc&skip=0',
      '/video?sorting=rise&days=7&order=desc&skip=0',
    ],
  },
  {
    host: 'tiktok-api23.p.rapidapi.com',
    paths: [
      '/api/post/discover?keyword=DCA&page=1',
      '/api/search/video?keyword=DCA&cursor=0&search_id=0',
      '/api/search/video?keyword=crypto&cursor=0&search_id=0',
      '/api/post/discover?keyword=viral&page=1',
    ],
  },
]

for (const { host, paths } of probes) {
  console.log('\n====', host)
  for (const path of paths) {
    try {
      const res = await fetch(`https://${host}${path}`, {
        headers: {
          'x-rapidapi-key': key,
          'x-rapidapi-host': host,
        },
        signal: AbortSignal.timeout(20000),
      })
      const text = await res.text()
      let json: unknown = null
      try {
        json = JSON.parse(text)
      } catch {
        /* not json */
      }
      console.log(res.status, path.slice(0, 90), `bytes=${text.length}`)
      if (json) console.log(JSON.stringify(shape(json)).slice(0, 700))
      else console.log(text.slice(0, 180))
    } catch (e) {
      console.log('ERR', path, e instanceof Error ? e.message : e)
    }
  }
}
