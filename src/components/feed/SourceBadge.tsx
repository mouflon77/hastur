import type { BadgeSource } from '#/data/types'
import { SourceMark } from '#/components/feed/SourceMark'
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

const liveTone: Record<BadgeSource, string> = {
  news: 'border-cool/55 bg-cool/10 text-cool',
  x: 'border-cool/55 bg-cool/10 text-cool',
  youtube: 'border-[#ff4d4d]/55 bg-[#ff4d4d]/10 text-[#ff4d4d]',
  reddit: 'border-[#ff7a59]/55 bg-[#ff7a59]/10 text-[#ff7a59]',
  sports: 'border-cool/55 bg-cool/10 text-cool',
  tiktok: 'border-white/20 bg-white/8 text-muted-foreground',
}

export function SourceBadge({
  source,
  live,
}: {
  source: BadgeSource
  live: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase',
        live ? liveTone[source] : 'border-white/15 bg-white/5 text-muted-foreground',
      )}
    >
      <SourceMark source={source} className="h-3.5 w-3.5" />
      {sourceLabel[source]}
      <span className="opacity-70">{live ? 'live' : 'stale'}</span>
    </span>
  )
}
