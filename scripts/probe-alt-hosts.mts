/** Probe alternate RapidAPI TikTok hosts with the same key. */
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

const probes: Array<{ host: string; path: string }> = [
  {
    host: 'tiktok-scraper7.p.rapidapi.com',
    path: '/feed/search?keywords=viral&count=5&region=US',
  },
  {
    host: 'tiktok-scraper7.p.rapidapi.com',
    path: '/feed/list?region=US&count=5',
  },
  {
    host: 'tiktok-api6.p.rapidapi.com',
    path: '/search/video?keywords=viral&count=5',
  },
  {
    host: 'tiktok-video-no-watermark2.p.rapidapi.com',
    path: '/feed/search?keywords=DCA&count=5&region=US',
  },
  {
    host: 'tokapi-mobile-version.p.rapidapi.com',
    path: '/v1/search/post?keyword=viral&offset=0&count=5',
  },
  {
    host: 'tiktok-download-video1.p.rapidapi.com',
    path: '/getVideoDetail?url=https://www.tiktok.com/@scout2015/video/6718339396983385349',
  },
]

for (const { host, path } of probes) {
  try {
    const res = await fetch(`https://${host}${path}`, {
      headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': host },
      signal: AbortSignal.timeout(15000),
    })
    const text = await res.text()
    console.log('\n', res.status, host, path.slice(0, 60))
    console.log(text.slice(0, 280).replace(/\s+/g, ' '))
  } catch (e) {
    console.log('ERR', host, e instanceof Error ? e.message : e)
  }
}
