import { ExternalLink } from 'lucide-react'
import {
  getLaunchExplorer,
  shortAddress,
} from '#/modules/chain/explorer'
import { cn } from '#/lib/cn'
import type { Launch } from '#/data/types'

/** Truncated CA → Solscan / Robinscan; hover shows full address + explorer. */
export function ContractLink({
  launch,
  className,
}: {
  launch: Pick<Launch, 'address' | 'chain' | 'venue'>
  className?: string
}) {
  const explorer = getLaunchExplorer(launch)
  const short = shortAddress(launch.address)
  const tip = explorer
    ? `${launch.address}\nOpen on ${explorer.label}`
    : launch.address

  if (!explorer) {
    return (
      <span
        className={cn('font-mono text-[11px] text-muted-foreground/80', className)}
        title={tip}
      >
        {short}
      </span>
    )
  }

  return (
    <a
      href={explorer.url}
      target="_blank"
      rel="noopener noreferrer"
      title={tip}
      className={cn(
        'group/ca relative inline-flex max-w-full items-center gap-1 font-mono text-[11px] text-muted-foreground/90 transition-colors hover:text-brand',
        className,
      )}
    >
      <span className="truncate">{short}</span>
      <ExternalLink className="h-3 w-3 shrink-0 opacity-45 group-hover/ca:opacity-80" />
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 hidden w-max max-w-[min(20rem,80vw)] rounded-lg border border-white/10 bg-black/95 px-2.5 py-1.5 text-left shadow-lg group-hover/ca:block"
      >
        <span className="block break-all font-mono text-[10px] leading-snug text-foreground">
          {launch.address}
        </span>
        <span className="mt-0.5 block text-[10px] text-muted-foreground">
          Open on {explorer.label} ↗
        </span>
      </span>
    </a>
  )
}
