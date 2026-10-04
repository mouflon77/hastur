import { ContractLink } from '#/components/pulse/ContractLink'
import { LifecycleChip } from '#/components/pulse/LifecycleChip'
import { launchDisplayName } from '#/modules/chain/enrich'
import { ageLabel } from '#/modules/ingest/trends'
import type { CoinRow } from '#/data/types'
import { cn } from '#/lib/cn'

/** Coin row for Pulse match board (real mints + matched lore jumps). */
export function CoinCard({
  coin,
  onJumpToNarrative,
  highlighted,
}: {
  coin: CoinRow
  onJumpToNarrative?: (narrativeId: string) => void
  highlighted?: boolean
}) {
  const display = launchDisplayName(coin)

  return (
    <div
      id={`coin-${coin.id}`}
      className={cn(
        'panel w-full scroll-mt-4 p-4 text-left md:p-5',
        highlighted && 'ring-2 ring-brand/70 ring-offset-2 ring-offset-background',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold tracking-tight">{display.title}</h3>
            {display.unpaired ? (
              <span className="font-mono text-sm text-muted-foreground">{display.ticker}</span>
            ) : (
              <span
                className={cn(
                  'font-mono text-sm font-bold',
                  coin.lifecycle_stage === 'dust' ? 'text-red-400' : 'text-brand',
                )}
              >
                ${display.ticker}
              </span>
            )}
            {display.unpaired ? (
              <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                Not paired yet
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {coin.venue} · {coin.chain} · {ageLabel(coin.launched_at)}
            {display.unpaired ? ' · ticker fills when Dex lists a pair' : ''}
          </p>
          {coin.description ? (
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-foreground/80">
              {coin.description}
            </p>
          ) : null}
          <div className="mt-1">
            <ContractLink launch={coin} />
          </div>
        </div>
        <LifecycleChip
          stage={coin.lifecycle_stage}
          symbol={display.unpaired ? 'NEW' : coin.symbol}
          venue={coin.venue}
          address={coin.address}
        />
      </div>

      {coin.narratives.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="self-center text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
            Matched lore
          </span>
          {coin.narratives.slice(0, 4).map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onJumpToNarrative?.(n.id)}
              className="rounded-full border border-brand/25 bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand transition-colors hover:border-brand/50"
            >
              {n.title}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          No narrative match yet — waiting on next match pass.
        </p>
      )}
    </div>
  )
}
