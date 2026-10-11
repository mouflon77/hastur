import type { BadgeSource } from '#/data/types'
import { sourceCapsuleSrc } from '#/lib/sourceCapsule'
import { cn } from '#/lib/cn'

/** Glyph only. Color comes from the capsule text. */
export function SourceMark({
  source,
  className,
}: {
  source: BadgeSource
  className?: string
}) {
  const src = sourceCapsuleSrc(source)
  if (!src) return null
  return (
    <span
      aria-hidden
      className={cn('inline-block shrink-0 bg-current', className)}
      style={{
        WebkitMaskImage: `url(${src})`,
        maskImage: `url(${src})`,
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
      }}
    />
  )
}
