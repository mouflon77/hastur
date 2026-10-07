import { cn } from '#/lib/cn'

/** Full lockup — Yellow Sign + “hastur” wordmark + beta. */
export function HasturLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <HasturMark className="h-7 w-7" />
      <span className="text-lg font-bold tracking-tight lowercase text-foreground">
        hastur
      </span>
      <span className="rounded-full border border-brand/50 bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-brand lowercase">
        beta
      </span>
    </span>
  )
}

/** Approved members. Yellow capsule, yellow text. */
export function BetaTesterBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border border-brand/50 bg-brand/10 px-2 py-0.5 text-[10px] font-bold tracking-wide text-brand',
        className,
      )}
    >
      beta tester
    </span>
  )
}

/** Yellow Sign mark only. */
export function HasturMark({ className }: { className?: string }) {
  return (
    <img
      src="/brand/hastur-mark.png"
      alt=""
      aria-hidden
      className={cn('h-7 w-7 object-contain', className)}
    />
  )
}
