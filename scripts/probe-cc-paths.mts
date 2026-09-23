/**
 * Exhaustive Creative Center path probe.
 *   npx tsx --tsconfig tsconfig.json scripts/probe-cc-paths.mts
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

loadEnv()
const key = process.env.RAPIDAPI_KEY!
const host = 'tiktok-creative-center-api.p.rapidapi.com'

const paths = [
  // ads (known working)
  '/api/trending/ads?page=1&order_by=ctr&limit=2&country=US&period=7',
  '/api/trending/ads?page=1&order_by=like&limit=2&country=US&period=30',
  '/api/v1/popular/ad/list?period=7&page=1&limit=2&country_code=US',
  // hashtags
  '/api/trending/hashtag?page=1&limit=2&period=7&country=US&sort_by=popular',
  '/api/v1/popular/trend/hashtag/list?period=7&page=1&limit=2&country_code=US',
  '/api/v1/popular/hashtag/list?period=7&page=1&limit=2&country_code=US',
  '/api/trend/hashtag/list?page=1&limit=2&period=7&country_code=US',
  // videos / posts
  '/api/trending/video?page=1&limit=2&period=7&country=US',
  '/api/trending/videos?page=1&limit=2&period=7&country=US',
  '/api/v1/popular/trend/video/list?period=7&page=1&limit=2&country_code=US',
  '/api/v1/popular/video/list?period=7&page=1&limit=2&country_code=US',
  '/api/trend/video/list?page=1&limit=2&period=7&country_code=US',
  // sounds
  '/api/trending/song?page=1&limit=2&period=7&country=US',
  '/api/trending/sound?page=1&limit=2&period=7&country=US',
  '/api/v1/popular/trend/song/list?period=7&page=1&limit=2&country_code=US',
  // creators
  '/api/trending/creator?page=1&limit=2&period=7&country=US',
  '/api/v1/popular/creator/list?period=7&page=1&limit=2&country_code=US',
  // keyword / search
  '/api/trend/keyword/list?page=1&limit=2&period=7&country_code=US',
  '/api/v1/popular/trend/list?period=7&page=1&limit=2&country_code=US&type=hashtag',
  '/api/creative/insights?page=1&limit=2&country=US&period=7',
]

function brief(text: string, json: unknown): string {
  if (!json || typeof json !== 'object') return text.slice(0, 120)
  const o = json as Record<string, unknown>
  const msg = String(o.msg ?? o.message ?? '')
  const code = o.code
  const data = o.data
  let rows = 0
  let keys = ''
  if (Array.isArray(data)) {
    rows = data.length
    keys = 'data[]'
  } else if (data && typeof data === 'object') {
    keys = Object.keys(data as object).join(',')
    for (const v of Object.values(data as object)) {
      if (Array.isArray(v)) rows = Math.max(rows, v.length)
    }
  }
  return `code=${code} msg=${msg.slice(0, 40)} keys=${keys} rows=${rows}`
}

for (const path of paths) {
  try {
    const res = await fetch(`https://${host}${path}`, {
      headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host },
      signal: AbortSignal.timeout(15000),
    })
    const text = await res.text()
    let json: unknown = null
    try {
      json = JSON.parse(text)
    } catch {
      /* */
    }
    console.log(res.status, brief(text, json), '|', path.slice(0, 100))
  } catch (e) {
    console.log('ERR', path, e instanceof Error ? e.message : e)
  }
}
