import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import type { OnboardingQuestionStats, OnboardingSlice } from '#/lib/onboarding'
import { audienceStatsFn, onboardingStatsFn } from '#/server/auth'
import type { AudienceSnapshot } from '#/data/queries/visits'

const COLORS = ['#fbca37', '#2ecc71', '#4e95ff', '#ff7a59', '#c084fc']

function Pie({ slices }: { slices: OnboardingSlice[] }) {
  const total = slices.reduce((sum, slice) => sum + slice.count, 0)
  if (total === 0) {
    return (
      <svg viewBox="0 0 120 120" className="h-36 w-36" aria-hidden>
        <circle cx="60" cy="60" r="46" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="16" />
      </svg>
    )
  }
  const only = slices.find((slice) => slice.count === total)
  if (only) {
    const color = COLORS[slices.indexOf(only) % COLORS.length]
    return (
      <svg viewBox="0 0 120 120" className="h-36 w-36" aria-hidden>
        <circle cx="60" cy="60" r="46" fill={color} />
        <circle cx="60" cy="60" r="28" fill="#12131a" />
      </svg>
    )
  }
  let angle = -Math.PI / 2
  const arcs = slices.map((slice, index) => {
    const sweep = (slice.count / total) * Math.PI * 2
    const start = angle
    const end = angle + sweep
    angle = end
    if (slice.count === 0) return null
    const large = sweep > Math.PI ? 1 : 0
    const x1 = 60 + 46 * Math.cos(start)
    const y1 = 60 + 46 * Math.sin(start)
    const x2 = 60 + 46 * Math.cos(end)
    const y2 = 60 + 46 * Math.sin(end)
    return (
      <path
        key={slice.optionId}
        d={`M 60 60 L ${x1} ${y1} A 46 46 0 ${large} 1 ${x2} ${y2} Z`}
        fill={COLORS[index % COLORS.length]}
      />
    )
  })
  return (
    <svg viewBox="0 0 120 120" className="h-36 w-36" aria-hidden>
      {arcs}
      <circle cx="60" cy="60" r="28" fill="#12131a" />
    </svg>
  )
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string
  value: string
  detail: string
}) {
  return (
    <article className="panel p-4">
      <p className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold tracking-tight">{value}</p>
      <p className="mt-1 text-[11px] text-muted-foreground">{detail}</p>
    </article>
  )
}

export function OnboardingCharts() {
  const load = useServerFn(onboardingStatsFn)
  const loadAudience = useServerFn(audienceStatsFn)
  const [stats, setStats] = useState<OnboardingQuestionStats[] | null>(null)
  const [audience, setAudience] = useState<AudienceSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([load(), loadAudience()])
      .then(([rows, snapshot]) => {
        if (!cancelled) {
          setStats(rows)
          setAudience(snapshot)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load answers')
        }
      })
    return () => {
      cancelled = true
    }
  }, [load, loadAudience])

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Onboarding answers</h2>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
          Users are members and admins. Onboarded counts only those people who
          finished every question. Came back starts as every user, and opening
          the app counts. Retention starts at 100% and falls for people who do
          not open hastur during a week.
        </p>
      </div>
      {audience ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            label="Users"
            value={String(audience.users)}
            detail="Members and admins"
          />
          <Stat
            label="Onboarded"
            value={String(audience.onboarded)}
            detail="Finished every question"
          />
          <Stat
            label="Came back"
            value={String(audience.returned)}
            detail={
              audience.openingWeek
                ? 'Every user during this first week'
                : 'Opened the app during the last 7 days'
            }
          />
          <Stat
            label="Retention"
            value={`${audience.retentionPct}%`}
            detail={
              audience.openingWeek
                ? 'Starts at 100% for the first week'
                : 'Share of users who opened during the week'
            }
          />
        </div>
      ) : null}
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      {!stats && !error ? (
        <p className="text-xs text-muted-foreground">Loading answers…</p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2">
        {(stats ?? []).map((question) => (
          <article key={question.questionId} className="panel space-y-4 p-5">
            <div>
              <h3 className="text-sm font-semibold">{question.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground">{question.prompt}</p>
              <p className="mt-2 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
                {question.total} {question.total === 1 ? 'response' : 'responses'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-5">
              <Pie slices={question.slices} />
              <ul className="min-w-0 flex-1 space-y-2">
                {question.slices.map((slice, index) => {
                  const pct =
                    question.total === 0
                      ? 0
                      : Math.round((slice.count / question.total) * 100)
                  return (
                    <li key={slice.optionId} className="flex items-start gap-2 text-xs">
                      <span
                        className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: COLORS[index % COLORS.length] }}
                      />
                      <span className="text-foreground">
                        {slice.label}
                        <span className="ml-1.5 text-muted-foreground">
                          {slice.count} · {pct}%
                        </span>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
