/** Resolve Creative Center ad IDs via TikTok oEmbed → real captions. */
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
  '/api/trending/ads?page=1&order_by=like&limit=8&country=US&period=7'
const res = await fetch(`https://${host}${path}`, {
  headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host },
})
const json = (await res.json()) as {
  data?: { materials?: Array<{ id?: string; like?: number; ad_title?: string }> }
}
const mats = json?.data?.materials ?? []
console.log('ads', mats.length)

for (const m of mats.slice(0, 6)) {
  const id = String(m.id ?? '')
  const url = `https://www.tiktok.com/@/video/${id}`
  try {
    const oe = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(12000),
      },
    )
    const text = await oe.text()
    console.log('\nid', id, 'like', m.like, 'ad_title', m.ad_title, 'oembed', oe.status)
    console.log(text.slice(0, 400))
  } catch (e) {
    console.log('ERR', id, e instanceof Error ? e.message : e)
  }
}
