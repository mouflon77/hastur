import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

function loadEnv(name: string) {
  const path = resolve(process.cwd(), name)
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const eq = t.indexOf('=')
    if (eq < 1) continue
    const k = t.slice(0, eq).trim()
    let v = t.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
    if (!process.env[k]) process.env[k] = v
  }
}
loadEnv('.env')
const key = process.env.RAPIDAPI_KEY!
const host = process.env.RAPIDAPI_TIKTOK_HOST || 'tiktok-api23.p.rapidapi.com'
const q = process.argv[2] || 'funny'
const paths = [
  `/api/search/video?keyword=${encodeURIComponent(q)}&cursor=0`,
  `/api/search/general/full?keyword=${encodeURIComponent(q)}&cursor=0&search_id=0`,
  `/api/post/discover?keyword=${encodeURIComponent(q)}&page=1`,
  `/api/trending/video?page=1&limit=10`,
  `/api/recommend/item_list?count=10&cursor=0`,
]
for (const p of paths) {
  const res = await fetch(`https://${host}${p}`, {
    headers: {
      'x-rapidapi-key': key,
      'x-rapidapi-host': host,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(20000),
  })
  const j = await res.json()
  const keys = Object.keys(j as object)
  const str = JSON.stringify(j)
  const hasItems = /item_list|videoList|"videos"|aweme_list/.test(str)
  const count =
    (j as { item_list?: unknown[] }).item_list?.length ??
    (j as { videoList?: unknown[] }).videoList?.length ??
    (j as { data?: { videos?: unknown[] } }).data?.videos?.length ??
    0
  console.log(res.status, p, 'keys=', keys.join(','), 'count=', count, 'has=', hasItems)
  if (count > 0) {
    console.log('SAMPLE', str.slice(0, 500))
    break
  }
}
