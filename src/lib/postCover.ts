import type { NarrativeCover, PostKind } from '#/data/types'
import { isRedditSignal } from '#/lib/reddit'

const YOUTUBE_ID = /^[\w-]{11}$/

const DEFAULT_SRC: Record<PostKind, string> = {
  youtube: '/brand/defaults/youtube.svg',
  x: '/brand/defaults/x.png',
  news: '/brand/defaults/news.png',
  reddit: '/brand/defaults/reddit.png',
}

/** Replace these files to change the fallback art. */
export function defaultCoverSrc(kind: PostKind): string {
  return DEFAULT_SRC[kind]
}

/**
 * Prefer a real picture. YouTube thumbs come from the video id we already store.
 * X, news, and Reddit have no saved image, so they fall back to the source default.
 */
export function coverFromSignals(
  signals: Array<{ source: string; source_id: string; url?: string | null }>,
): NarrativeCover {
  const live = signals.filter(
    (signal) => !String(signal.source_id).startsWith('demo-'),
  )
  const youtube = live.find(
    (signal) =>
      signal.source === 'youtube' && YOUTUBE_ID.test(signal.source_id),
  )
  if (youtube) {
    return {
      kind: 'youtube',
      src: `https://i.ytimg.com/vi/${youtube.source_id}/hqdefault.jpg`,
    }
  }
  if (live.some((signal) => isRedditSignal(signal))) {
    return { kind: 'reddit', src: null }
  }
  if (live.some((signal) => signal.source === 'x')) {
    return { kind: 'x', src: null }
  }
  return { kind: 'news', src: null }
}
