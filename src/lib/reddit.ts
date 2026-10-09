import type { BadgeSource } from '#/data/types'

/** Reddit is ingested as news. The id or url is what marks the post. */
export function isRedditSignal(signal: {
  source?: string | null
  source_id?: string | null
  url?: string | null
}): boolean {
  if (signal.source && signal.source !== 'news') return false
  const id = (signal.source_id ?? '').toLowerCase()
  const url = (signal.url ?? '').toLowerCase()
  return id.startsWith('reddit-') || id.includes('reddit.com') || url.includes('reddit.com')
}

/** One capsule per kind. A reddit post is not also a News capsule. */
export function displayBadges(
  signals: Array<{ source: string; source_id?: string | null; url?: string | null }>,
): BadgeSource[] {
  const out: BadgeSource[] = []
  for (const signal of signals) {
    const badge: BadgeSource = isRedditSignal(signal)
      ? 'reddit'
      : (signal.source as BadgeSource)
    if (!out.includes(badge)) out.push(badge)
  }
  return out
}
