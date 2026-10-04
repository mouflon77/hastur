import { cn } from '#/lib/cn'

/** Pulse heart in the current text color. Pulse uses brand gold. */
export function PulseHeart({
  filled = false,
  className,
}: {
  filled?: boolean
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 48 44"
      aria-hidden
      className={cn('h-5 w-5', className)}
    >
      <path
        d="M24 40C24 40 6 28 6 16.5 6 10 10.5 6 16 6c3.4 0 6 1.8 8 4.6C26 7.8 28.6 6 32 6c5.5 0 10 4 10 10.5C42 28 24 40 24 40Z"
        fill="currentColor"
        fillOpacity={filled ? 0.32 : 0}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M1.5 23.5h8.2l3.4-7.4 4.4 13 3.8-9.6 3.1 5.4H46.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
