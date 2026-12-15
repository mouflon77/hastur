import { extractEntities } from '#/modules/ingest/trends'
import { getServerEnv } from '#/server/env.server'
import type { RawSignal } from '#/data/types'

type YtVideo = {
  id?: string
  snippet?: {
    title?: string
    publishedAt?: string
    channelTitle?: string
  }
  statistics?: {
    viewCount?: string
    likeCount?: string
    commentCount?: string
  }
}

export type IngestBatch = {
  signals: RawSignal[]
  error?: string
  keyPresent: boolean
}

/**
 * YouTube Data API v3 — mostPopular chart (US).
 * Requires YOUTUBE_API_KEY.
 */
export async function fetchYouTubeSignals(
  limit = 25,
): Promise<IngestBatch> {
  const key = (await getServerEnv('YOUTUBE_API_KEY'))?.trim()
  if (!key) {
    return {
      signals: [],
      error: 'YOUTUBE_API_KEY missing on Worker',
      keyPresent: false,
    }
  }

  try {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos')
    url.searchParams.set('part', 'snippet,statistics')
    url.searchParams.set('chart', 'mostPopular')
    url.searchParams.set('regionCode', 'US')
    url.searchParams.set('maxResults', String(Math.min(50, Math.max(1, limit))))
    url.searchParams.set('key', key)

    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return {
        signals: [],
        error: `YouTube ${res.status}: ${body.slice(0, 280)}`,
        keyPresent: true,
      }
    }
    const json = (await res.json()) as { items?: YtVideo[] }
    const out: RawSignal[] = []
    for (const v of json.items ?? []) {
      const id = v.id
      if (!id) continue
      const title = (v.snippet?.title ?? '').trim()
      if (!title) continue
      const channel = v.snippet?.channelTitle?.trim()
      const views = Number(v.statistics?.viewCount ?? 0)
      const likes = Number(v.statistics?.likeCount ?? 0)
      const comments = Number(v.statistics?.commentCount ?? 0)
      const engagement = Math.round(
        Math.log10(Math.max(views, 1)) * 40 + likes / 100 + comments / 50,
      )
      const body = channel ? `${title} — ${channel}` : title
      out.push({
        source: 'youtube',
        source_id: id,
        body,
        url: `https://www.youtube.com/watch?v=${id}`,
        entities: extractEntities(`${title} ${channel ?? ''}`),
        engagement: Math.max(1, engagement),
        occurred_at: v.snippet?.publishedAt ?? new Date().toISOString(),
      })
    }
    return {
      signals: out,
      keyPresent: true,
      error: out.length ? undefined : 'YouTube returned 0 items',
    }
  } catch (e) {
    return {
      signals: [],
      keyPresent: true,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}

/**
 * One YouTube search for a Desk top-30 ticker. Uses search.list (1 quota unit).
 */
export async function searchYouTubeForTicker(
  symbol: string,
  limit = 5,
): Promise<IngestBatch> {
  const key = (await getServerEnv('YOUTUBE_API_KEY'))?.trim()
  const sym = symbol.trim().replace(/^\$/, '')
  if (!key) {
    return {
      signals: [],
      error: 'YOUTUBE_API_KEY missing on Worker',
      keyPresent: false,
    }
  }
  if (sym.length < 2) {
    return { signals: [], error: 'empty ticker', keyPresent: true }
  }

  try {
    const url = new URL('https://www.googleapis.com/youtube/v3/search')
    url.searchParams.set('part', 'snippet')
    url.searchParams.set('q', `$${sym}`)
    url.searchParams.set('type', 'video')
    url.searchParams.set('order', 'date')
    url.searchParams.set('maxResults', String(Math.min(10, Math.max(1, limit))) )
    url.searchParams.set('key', key)

    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      return {
        signals: [],
        error: `YouTube search ${res.status}: ${body.slice(0, 280)}`,
        keyPresent: true,
      }
    }
    const json = (await res.json()) as {
      items?: Array<{
        id?: { videoId?: string }
        snippet?: {
          title?: string
          publishedAt?: string
          channelTitle?: string
        }
      }>
    }
    const out: RawSignal[] = []
    for (const item of json.items ?? []) {
      const id = item.id?.videoId
      const title = (item.snippet?.title ?? '').trim()
      if (!id || !title) continue
      const channel = item.snippet?.channelTitle?.trim()
      const body = channel ? `${title} — ${channel}` : title
      out.push({
        source: 'youtube',
        source_id: id,
        body,
        url: `https://www.youtube.com/watch?v=${id}`,
        entities: extractEntities(`${title} ${channel ?? ''} $${sym}`),
        engagement: 5,
        occurred_at: item.snippet?.publishedAt ?? new Date().toISOString(),
      })
    }
    return {
      signals: out,
      keyPresent: true,
      error: out.length ? undefined : 'YouTube ticker search returned 0 items',
    }
  } catch (e) {
    return {
      signals: [],
      keyPresent: true,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}
