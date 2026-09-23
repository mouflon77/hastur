/**
 * Probe Creative Center keyword + videos-by-keyword (NOT ads).
 *   npx tsx --tsconfig tsconfig.json scripts/probe-cc-keywords.mts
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
    for (const [k, val] of Object.entries(v as object).slice(0, 16)) {
      o[k] = shape(val, d + 1)
    }
    return o
  }
  if (typeof v === 'string') return v.slice(0, 120)
  return v
}

loadEnv()
const key = process.env.RAPIDAPI_KEY!
const host = 'tiktok-creative-center-api.p.rapidapi.com'

async function hit(path: string) {
  const res = await fetch(`https://${host}${path}`, {
    headers: {
      'x-rapidapi-key': key,
      'x-rapidapi-host': host,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(20000),
  })
  const text = await res.text()
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    /* */
  }
  console.log('\n', res.status, path)
  if (json) console.log(JSON.stringify(shape(json)).slice(0, 900))
  else console.log(text.slice(0, 200))
  return json
}

const keywordPaths = [
  '/api/trending/keyword?page=1&limit=20&period=7&country=US',
  '/api/trending/keywords?page=1&limit=20&period=7&country=US',
  '/api/trend/keyword/list?page=1&limit=20&period=7&country_code=US',
]

let keywords: string[] = []
for (const p of keywordPaths) {
  const json = await hit(p)
  if (!json || typeof json !== 'object') continue
  const root = json as Record<string, unknown>
  if (String(root.msg ?? '').toLowerCase().includes('deprecated')) continue
  const data = root.data
  const rows: unknown[] = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? ((Object.values(data as object).find((v) => Array.isArray(v)) as
          | unknown[]
          | undefined) ?? [])
      : []
  for (const row of rows.slice(0, 8)) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const name = String(
      r.keyword ?? r.keyword_name ?? r.name ?? r.title ?? r.query ?? '',
    ).trim()
    if (name) keywords.push(name)
  }
  if (keywords.length) break
}

keywords = [...new Set(keywords)].slice(0, 5)
if (!keywords.length) keywords = ['viral', 'DCA', 'meme']
console.log('\nKEYWORDS', keywords)

const videoPathsFor = (kw: string) => [
  `/api/trending/video?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(kw)}`,
  `/api/trending/videos?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(kw)}`,
  `/api/trending/video/keyword?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(kw)}`,
  `/api/keyword/video?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(kw)}`,
  `/api/trending/keyword/video?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(kw)}`,
  `/api/search/video?keyword=${encodeURIComponent(kw)}&page=1&limit=10&country=US&period=7`,
]

const kw = keywords[0]!
for (const p of videoPathsFor(kw)) {
  await hit(p)
}
