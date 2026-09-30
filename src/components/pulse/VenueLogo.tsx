import type { Venue } from '#/data/types'
import { cn } from '#/lib/cn'

const VENUE_LOGO: Record<Venue, { src: string; label: string }> = {
  pumpfun: { src: '/brand/pumpfun.webp', label: 'pump.fun' },
  pons: { src: '/brand/pons.png', label: 'Pons' },
}

/** Venue mark — pump.fun capsule / Pons glassy P. */
export function VenueLogo({
  venue,
  className,
  size = 16,
}: {
  venue: string
  className?: string
  size?: number
}) {
  const meta =
    venue === 'pumpfun' || venue === 'pons' ? VENUE_LOGO[venue] : null
  if (!meta) {
    return (
      <span
        title={venue}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-md bg-white/10 text-[9px] font-bold uppercase text-muted-foreground',
          className,
        )}
        style={{ width: size, height: size }}
      >
        {venue.slice(0, 2)}
      </span>
    )
  }

  return (
    <img
      src={meta.src}
      alt={meta.label}
      title={meta.label}
      width={size}
      height={size}
      className={cn('shrink-0 object-contain', className)}
      draggable={false}
    />
  )
}
