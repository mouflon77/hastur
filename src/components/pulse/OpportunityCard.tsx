import { cn } from '#/lib/cn'

const stageRing = {
  early: 'stroke-signal',
  forming: 'stroke-cool',
  accelerating: 'stroke-brand',
} as const

/** Minimal card: circular score + title only. */
export function OpportunityCard({
  title,
  score,
  stage,
  onClick,
}: {
  title: string
  score: number
  stage: 'early' | 'forming' | 'accelerating'
  onClick: () => void
}) {
  const clamped = Math.max(0, Math.min(100, score))
  const r = 42
  const c = 2 * Math.PI * r
  const offset = c - (clamped / 100) * c

  return (
    <button
      type="button"
      onClick={onClick}
      className="panel panel-hover rise flex w-full flex-col items-center gap-4 p-6 text-center"
    >
      <div className="relative h-28 w-28">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="8"
          />
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            className={cn(stageRing[stage])}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            style={{
              filter: 'drop-shadow(0 0 8px rgba(245,176,65,0.35))',
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center rotate-0">
          <span className="num text-2xl font-bold text-foreground">{clamped}</span>
          <span className="label-xs !normal-case tracking-wide text-muted-foreground">
            score
          </span>
        </div>
      </div>
      <h3 className="line-clamp-2 text-sm font-semibold tracking-tight text-foreground">
        {title}
      </h3>
    </button>
  )
}
