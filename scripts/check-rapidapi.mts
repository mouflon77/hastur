/**
 * Check each configured TikTok RapidAPI host.
 *   npm run check:rapidapi
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { TIKTOK_HOST_RECOMMENDATIONS } from '../src/modules/ingest/tiktok.ts'

function loadEnvFile(name: string) {
  const path = resolve(process.cwd(), name)
  if (!existsSync(path)) return
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    let val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
    if (!(key in process.env) || process.env[key] === '') process.env[key] = val
  }
}

loadEnvFile('.env')
loadEnvFile('.env.local')

const key = process.env.RAPIDAPI_KEY?.trim()
const configured = (
  process.env.RAPIDAPI_TIKTOK_HOSTS ||
  process.env.RAPIDAPI_TIKTOK_HOST ||
  ''
)
  .split(',')
  .map((h) => h.trim())
  .filter(Boolean)

console.log('--- RapidAPI TikTok multi-host check ---')
console.log(
  'RAPIDAPI_KEY:',
  key ? `set (${key.length} chars, …${key.slice(-4)})` : 'MISSING',
)
console.log('configured hosts:', configured.length ? configured.join(', ') : '(none)')

if (!key) {
  console.error('Add RAPIDAPI_KEY to .env')
  process.exit(1)
}

console.log('\nRecommended subscribe set:')
for (const r of TIKTOK_HOST_RECOMMENDATIONS) {
  const on = configured.includes(r.host) ? 'IN .env' : 'not configured'
  console.log(`- [${r.role}] ${r.host}`)
  console.log(`  ${r.why}`)
  console.log(`  status in env: ${on}`)
}

const hostsToProbe = configured.length
  ? configured
  : TIKTOK_HOST_RECOMMENDATIONS.map((r) => r.host)

type Probe = { host: string; ok: boolean; status: number; rows: number; note: string }

const probes: Probe[] = []

for (const host of hostsToProbe) {
  const path = host.includes('creative-center')
    ? `/api/trending/hashtag?page=1&limit=10&period=7&country=US&sort_by=popular`
    : host.includes('tiktok-most-trending')
      ? `/video?sorting=rise&days=1&order=desc&skip=0`
      : host.includes('tiktok-api23')
        ? `/api/post/discover?keyword=funny&page=1`
        : `/feed/search?keywords=funny&count=5&region=US`

  try {
    const res = await fetch(`https://${host}${path}`, {
      headers: {
        'x-rapidapi-key': key,
        'x-rapidapi-host': host,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(18000),
    })
    const text = await res.text()
    let json: unknown = null
    try {
      json = JSON.parse(text)
    } catch {
      /* ignore */
    }

    let rows = 0
    let note = res.statusText
    if (res.status === 403) note = 'NOT SUBSCRIBED (403)'
    else if (res.status === 429) note = 'RATE LIMITED (429)'
    else if (res.ok && json) {
      rows = countRows(json)
      note = rows > 0 ? `OK · ${rows} rows` : `OK but empty · keys=${Object.keys(json as object).join(',')}`
    } else {
      note = `HTTP ${res.status}`
    }

    probes.push({ host, ok: res.ok && rows > 0, status: res.status, rows, note })
    console.log(`\n${host}`)
    console.log(`  GET ${path}`)
    console.log(`  → ${note}`)
  } catch (e) {
    probes.push({
      host,
      ok: false,
      status: 0,
      rows: 0,
      note: e instanceof Error ? e.message : 'error',
    })
    console.log(`\n${host}`)
    console.log(`  → FAIL ${e instanceof Error ? e.message : e}`)
  }
}

const subscribed = probes.filter((p) => p.status !== 403 && p.status !== 0)
const missing = probes.filter((p) => p.status === 403)
const working = probes.filter((p) => p.ok)

console.log('\n--- summary ---')
console.log(`working with data: ${working.length}`)
console.log(`reachable/subscribed: ${subscribed.length}`)
if (missing.length) {
  console.log('subscribe next:')
  for (const m of missing) console.log(`  - ${m.host}`)
}

function countRows(json: unknown): number {
  if (Array.isArray(json)) return json.length
  if (!json || typeof json !== 'object') return 0
  const root = json as Record<string, unknown>
  const data = root.data as Record<string, unknown> | undefined
  if (data?.stats && Array.isArray(data.stats)) return data.stats.length
  if (data?.list && Array.isArray(data.list)) return data.list.length
  if (data && Array.isArray(data)) return data.length
  for (const k of ['videoList', 'item_list', 'itemList', 'videos', 'list', 'hashtags']) {
    if (Array.isArray(root[k])) return (root[k] as unknown[]).length
    if (data && Array.isArray(data[k])) return (data[k] as unknown[]).length
  }
  return 0
}
