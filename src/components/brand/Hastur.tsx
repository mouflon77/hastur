import { cn } from '#/lib/cn'

/** Full lockup — Yellow Sign + “hastur” wordmark + beta, one row. */
export function HasturLogo({
  className,
  size = 'nav',
}: {
  className?: string
  size?: 'nav' | 'hero'
}) {
  const hero = size === 'hero'
  return (
    <span
      className={cn(
        'inline-flex items-center',
        hero ? 'gap-3.5 md:gap-4' : 'gap-2.5',
        className,
      )}
    >
      <HasturMark
        className={cn(
          hero
            ? 'h-14 w-14 drop-shadow-[0_0_28px_rgba(251,202,55,0.45)] md:h-16 md:w-16'
            : 'h-7 w-7',
        )}
      />
      <span
        className={cn(
          'font-bold lowercase text-foreground',
          hero
            ? 'text-5xl tracking-tighter md:text-6xl'
            : 'text-lg tracking-tight',
        )}
      >
        hastur
      </span>
      <span
        className={cn(
          'rounded-full border border-brand/50 bg-brand/10 font-bold tracking-wide text-brand lowercase',
          hero ? 'px-2 py-0.5 text-[11px]' : 'px-1.5 py-0.5 text-[10px]',
        )}
      >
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
