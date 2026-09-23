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
const path =
  '/api/trending/ads?page=1&order_by=like&limit=3&country=US&period=30'
const res = await fetch(`https://${host}${path}`, {
  headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host },
})
console.log('status', res.status)
const json = (await res.json()) as {
  data?: { materials?: Array<Record<string, unknown>> }
}
const mats = json?.data?.materials ?? []
for (const m of mats) {
  console.log('KEYS', Object.keys(m).join(', '))
  console.log(
    JSON.stringify(
      {
        id: m.id,
        ad_title: m.ad_title,
        brand_name: m.brand_name,
        like: m.like,
        ctr: m.ctr,
        video_info: m.video_info,
        cover: m.cover,
        source: m.source,
        landing_page: m.landing_page,
        tiktok_item_id: m.tiktok_item_id,
        item_id: m.item_id,
      },
      null,
      2,
    ).slice(0, 2000),
  )
  console.log('====')
}
