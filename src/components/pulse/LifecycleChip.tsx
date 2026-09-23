import type { LifecycleStage } from '#/data/types'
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
            ? 'bg-risk/15 text-risk'
            : stage === 'ath'
              ? 'bg-brand/15 text-brand'
              : stage === 'graduated'
                ? 'bg-signal/15 text-signal'
                : 'bg-white/5 text-muted-foreground',
      )}
    >
      <span
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          demo
            ? 'bg-risk'
            : stage === 'dust'
              ? 'bg-risk'
              : stage === 'ath'
                ? 'bg-brand shadow-[0_0_6px_#fbca37]'
                : stage === 'graduated'
                  ? 'bg-signal'
                  : 'bg-muted-foreground',
        )}
      />
      <span>${symbol}</span>
      <span className="opacity-70">{demo ? 'Demo' : labels[stage]}</span>
      <span className="opacity-40">{venue}</span>
    </span>
  )
}
