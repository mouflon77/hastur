import type { LifecycleStage } from '#/data/types'
import { VenueLogo } from '#/components/pulse/VenueLogo'
import { cn } from '#/lib/cn'

const labels: Record<LifecycleStage, string> = {
  launched: 'Launched',
  graduated: 'Graduated',
  ath: 'ATH',
  dust: 'Dust',
}

export function LifecycleChip({
  stage,
  symbol,
  venue,
  demo,
}: {
  stage: LifecycleStage
  symbol: string
  venue: string
  demo?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold',
        demo
          ? 'bg-risk/10 text-risk'
          : stage === 'dust'
            ? 'border border-red-500/45 bg-red-500/15 text-red-400'
            : stage === 'ath'
              ? 'bg-brand/15 text-brand'
              : stage === 'graduated'
                ? 'bg-signal/15 text-signal'
                : 'bg-white/5 text-muted-foreground',
      )}
    >
      <VenueLogo venue={venue} size={14} />
      <span>${symbol}</span>
      <span className="opacity-70">{demo ? 'Demo' : labels[stage]}</span>
    </span>
  )
}
