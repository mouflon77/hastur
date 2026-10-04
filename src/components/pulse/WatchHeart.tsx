import { cn } from '#/lib/cn'

/** Rose pulse heart from the Hastur watch mark. Grey until it is saved. */
export function WatchHeart({
  on,
  onToggle,
  className,
}: {
  on: boolean
  onToggle: () => void
  className?: string
}) {
  const stroke = on ? '#c45368' : '#8d8794'
  const fill = on ? '#f6b7b4' : 'transparent'
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? 'Remove from watch list' : 'Add to watch list'}
      title={on ? 'On your watch list' : 'Watch this story'}
      onClick={(e) => {
        e.stopPropagation()
        e.preventDefault()
        onToggle()
      }}
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/30 transition-colors hover:border-white/25',
        className,
      )}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 32 32"
        aria-hidden="true"
        className="overflow-visible"
      >
        <path
          d="M16 27.2s-8.2-5-10.8-9.8C2.6 13.2 3.8 8.2 8.4 8.2c2.3 0 3.6 1.3 4.6 2.5 1-1.2 2.3-2.5 4.6-2.5 4.6 0 5.8 5 3.2 9.2C24.2 22.2 16 27.2 16 27.2z"
          fill={fill}
          stroke={stroke}
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <polyline
          points="1.5,16.5 7.5,16.5 10.5,11.5 13.8,21.5 17,13.5 20,18.5 23,16.5 30.5,16.5"
          fill="none"
          stroke={stroke}
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </button>
  )
}
