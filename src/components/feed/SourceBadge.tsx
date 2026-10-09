import { XLogo } from '#/components/brand/XLogo'
import type { SignalSource } from '#/data/types'
import { cn } from '#/lib/cn'

const sourceLabel: Record<SignalSource, string> = {
  x: 'X',
  youtube: 'YouTube',
  news: 'News',
  // Legacy DB rows only — not primary aggregators.
  sports: 'Sports',
  tiktok: 'Social',
}

export function SourceBadge({
  source,
  live,
}: {
  source: SignalSource
  live: boolean
}) {
  const isCool =
    source === 'x' ||
    source === 'youtube' ||
    source === 'news' ||
    source === 'sports'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase',
        isCool && live && 'bg-cool/15 text-cool',
        isCool && !live && 'bg-white/8 text-muted-foreground',
        !isCool && 'bg-white/8 text-muted-foreground',
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          live && isCool ? 'bg-cool' : live ? 'bg-brand' : 'bg-muted-foreground',
        )}
      />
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
