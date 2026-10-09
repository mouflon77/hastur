import { XLogo } from '#/components/brand/XLogo'
import type { BadgeSource } from '#/data/types'
import { cn } from '#/lib/cn'

const sourceLabel: Record<BadgeSource, string> = {
  x: 'X',
  youtube: 'YouTube',
  news: 'News',
  reddit: 'Reddit',
  // Legacy DB rows only — not primary aggregators.
  sports: 'Sports',
  tiktok: 'Social',
}

export function SourceBadge({
  source,
  live,
}: {
  source: BadgeSource
  live: boolean
}) {
  const isCool =
    source === 'x' ||
    source === 'youtube' ||
    source === 'news' ||
    source === 'sports'
  const isReddit = source === 'reddit'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase',
        isReddit && live && 'bg-[#ff7a59]/15 text-[#ff7a59]',
        isReddit && !live && 'bg-white/8 text-muted-foreground',
        isCool && live && 'bg-cool/15 text-cool',
        isCool && !live && 'bg-white/8 text-muted-foreground',
        !isCool && !isReddit && 'bg-white/8 text-muted-foreground',
      )}
    >
      {source === 'reddit' ? (
        <img
          src="/brand/defaults/reddit.png"
          alt=""
          className="h-3.5 w-3.5 rounded-full"
        />
      ) : (
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            live && isCool ? 'bg-cool' : live ? 'bg-brand' : 'bg-muted-foreground',
          )}
        />
      )}
      {source === 'x' ? (
        <>
          <XLogo className="h-2.5 w-2.5" />
          <span className="sr-only">X</span>
        </>
      ) : (
        sourceLabel[source]
      )}
      {live ? (
        <span className="opacity-70">live</span>
      ) : (
        <span className="opacity-70">stale</span>
      )}
    </span>
  )
}
