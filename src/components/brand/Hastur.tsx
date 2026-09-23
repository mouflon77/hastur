import { cn } from '#/lib/cn'

/** Full lockup — Yellow Sign + “hastur” wordmark. */
export function HasturLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <HasturMark className="h-7 w-7" />
      <span className="text-lg font-bold tracking-tight lowercase text-foreground">
        hastur
      </span>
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
