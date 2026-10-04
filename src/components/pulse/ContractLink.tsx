import { Copy, CopyCheck, ExternalLink } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  getLaunchExplorer,
  shortAddress,
} from '#/modules/chain/explorer'
import { cn } from '#/lib/cn'
import type { Launch } from '#/data/types'

/** Copy the full CA. Stays inside the token capsule; shows a check once copied. */
export function CopyAddressButton({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current)
    },
    [],
  )

  return (
    <button
      type="button"
      aria-label={copied ? 'Copied contract address' : 'Copy contract address'}
      title={copied ? 'Copied' : 'Copy CA'}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full p-0.5 transition-colors hover:bg-white/10',
        copied ? 'text-brand' : 'text-muted-foreground hover:text-foreground',
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void navigator.clipboard.writeText(address).then(
          () => {
            setCopied(true)
            if (timer.current != null) window.clearTimeout(timer.current)
            timer.current = window.setTimeout(() => setCopied(false), 1400)
          },
          () => setCopied(false),
        )
      }}
    >
      {copied ? (
        <CopyCheck className="h-3.5 w-3.5" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
    </button>
  )
}

/** Truncated CA capsule: open on FOMO, copy the full address in place. */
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

  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-black/30 py-0.5 pr-0.5 pl-2 font-mono text-[11px] text-muted-foreground/90',
        className,
      )}
    >
      {explorer ? (
        <a
          href={explorer.url}
          target="_blank"
          rel="noopener noreferrer"
          title={tip}
          className="group/ca relative inline-flex min-w-0 items-center gap-1 transition-colors hover:text-brand"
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
      ) : (
        <span className="truncate" title={tip}>
          {short}
        </span>
      )}
      <CopyAddressButton address={launch.address} />
    </span>
  )
}
