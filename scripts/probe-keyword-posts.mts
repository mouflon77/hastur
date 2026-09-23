/**
 * Probe keyword + keyword/posts (videos by keyword) slowly.
 *   npx tsx --tsconfig tsconfig.json scripts/probe-keyword-posts.mts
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

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

function shape(v: unknown, d = 0): unknown {
  if (d > 4) return '...'
  if (v == null) return v
  if (Array.isArray(v)) {
    return { _arr: v.length, sample: v[0] ? shape(v[0], d + 1) : null }
  }
  if (typeof v === 'object') {
    const o: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as object).slice(0, 18)) {
      o[k] = shape(val, d + 1)
    }
    return o
  }
  if (typeof v === 'string') return v.slice(0, 140)
  return v
}

loadEnv()
const key = process.env.RAPIDAPI_KEY!
const host = 'tiktok-creative-center-api.p.rapidapi.com'

async function hit(path: string) {
  await sleep(1200)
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
  if (json) console.log(JSON.stringify(shape(json)).slice(0, 1200))
  else console.log(text.slice(0, 200))
  return { res, json }
}

// 1) Trending keywords (user's screenshot endpoint)
await hit('/api/trending/keyword?page=1&limit=20&period=7&country=US')
await hit('/api/trending/keyword?page=1&limit=20&period=30&country=US&order_by=popular')
await hit('/api/trending/keyword?page=1&limit=20&period=7&country=US&keyword_type=6')

// 2) Videos by keyword — RapidAPI lists /api/trending/keyword/posts
for (const kw of ['DCA', 'meme', 'funny']) {
  await hit(
    `/api/trending/keyword/posts?page=1&limit=10&period=7&country=US&keyword=${encodeURIComponent(kw)}`,
  )
}

// 3) Trending videos (no keyword)
await hit('/api/trending/video?page=1&limit=10&period=7&country=US')
