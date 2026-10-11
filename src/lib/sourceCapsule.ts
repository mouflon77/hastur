import type { BadgeSource } from '#/data/types'

/** Round marks for filter chips and other small source capsules. */
const CAPSULE_SRC = {
  news: '/brand/sources/news.png',
  reddit: '/brand/sources/reddit.png',
  x: '/brand/sources/x.png',
  youtube: '/brand/sources/youtube.png',
} as const

export function sourceCapsuleSrc(
  source: keyof typeof CAPSULE_SRC,
): string
export function sourceCapsuleSrc(source: BadgeSource): string | null
export function sourceCapsuleSrc(source: BadgeSource): string | null {
  if (source in CAPSULE_SRC) {
    return CAPSULE_SRC[source as keyof typeof CAPSULE_SRC]
  }
  return null
}
