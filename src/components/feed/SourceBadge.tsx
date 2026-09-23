import type { SignalSource } from '#/data/types'
import { cn } from '#/lib/cn'

const sourceLabel: Record<SignalSource, string> = {
  x: 'X',
  tiktok: 'TikTok',
  news: 'News',
  sports: 'Sports',
}

export function SourceBadge({
  source,
  live,
}: {
  source: SignalSource
  live: boolean
}) {
  const isTikTok = source === 'tiktok'
  const isX = source === 'x'
  const isNews = source === 'news' || source === 'sports'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase',
        isTikTok && live && 'bg-signal/15 text-signal',
        isTikTok && !live && 'bg-signal/10 text-signal/80',
        isX && live && 'bg-cool/15 text-cool',
        isX && !live && 'bg-white/8 text-muted-foreground',
        isNews && live && 'bg-cool/15 text-cool',
        isNews && !live && 'bg-cool/10 text-cool/80',
        !isTikTok && !isX && !isNews && 'bg-white/8 text-muted-foreground',
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          live
            ? isTikTok
              ? 'bg-signal'
              : isX || isNews
                ? 'bg-cool'
                : 'bg-brand'
            : 'bg-muted-foreground',
        )}
      />
      {sourceLabel[source]}
      <span className="opacity-70">{live ? 'live' : 'sample'}</span>
    </span>
  )
}
