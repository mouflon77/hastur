import type { LifecycleStage } from '#/data/types'
import { CopyAddressButton } from '#/components/pulse/ContractLink'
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
  address,
  onJump,
  first,
  topFdv,
}: {
  stage: LifecycleStage
  symbol: string
  venue: string
  demo?: boolean
  address?: string
  onJump?: () => void
  first?: boolean
  topFdv?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full py-1 pr-1 pl-2.5 text-[11px] font-semibold',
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
      {onJump ? (
        <button
          type="button"
          className="font-semibold"
          onClick={(e) => {
            e.stopPropagation()
            onJump()
          }}
        >
          ${symbol}
        </button>
      ) : (
        <span>${symbol}</span>
      )}
      <span className="opacity-70">{demo ? 'Demo' : labels[stage]}</span>
      {first ? <span className="font-bold tracking-wide uppercase">First</span> : null}
      {topFdv ? <span className="font-bold tracking-wide uppercase">Top FDV</span> : null}
      {address ? <CopyAddressButton address={address} /> : null}
    </span>
  )
}
