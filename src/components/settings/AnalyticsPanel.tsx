import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import {
  ANALYTICS_PERIODS,
  type AnalyticsPeriod,
  type OutbreakSource,
  type StoryLane,
  type TokenAnalytics,
} from '#/lib/tokenAnalytics'
import { cn } from '#/lib/cn'
import { tokenAnalyticsFn } from '#/server/analytics'

const PERIOD_LABEL: Record<AnalyticsPeriod, string> = {
  '24h': '24h',
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
  all: 'All time',
}

const SOURCE_LABEL: Record<OutbreakSource, string> = {
  x: 'X',
  youtube: 'YouTube',
  reddit: 'Reddit',
  news: 'News',
}

const LANE_LABEL: Record<StoryLane, string> = {
  early: 'Early',
  forming: 'Forming',
  outbreak: 'Outbreak',
}

function formatDuration(hours: number | null): string {
  if (hours == null) return '—'
  if (hours < 48) return `${hours.toFixed(1)}h`
  return `${(hours / 24).toFixed(1)}d`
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

export function AnalyticsPanel() {
  const load = useServerFn(tokenAnalyticsFn)
  const [period, setPeriod] = useState<AnalyticsPeriod>('7d')
  const [stats, setStats] = useState<TokenAnalytics | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setError(null)
    load({ data: { period } })
      .then((next) => {
        if (!cancelled) setStats(next)
      })
      .catch(() => {
        if (!cancelled) {
          setStats(null)
          setError('Could not load analytics.')
        }
      })
    return () => {
      cancelled = true
    }
  }, [load, period])

  const dustShare =
    stats && stats.tracked > 0 ? Math.round((stats.dust / stats.tracked) * 100) : 0

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p className="max-w-xl text-sm text-muted-foreground">
          Tokens launched in this window. Outbreak means a linked story scored
          outbreak. A token can count in more than one source.
        </p>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {ANALYTICS_PERIODS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setPeriod(item)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold tracking-wide',
                period === item
                  ? 'border-brand/40 bg-brand/15 text-brand'
                  : 'border-white/10 bg-black/25 text-muted-foreground hover:text-foreground',
              )}
            >
              {PERIOD_LABEL[item]}
            </button>
          ))}
        </div>
      </div>

      {error ? <p className="text-sm text-red-300">{error}</p> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Tokens tracked"
          value={stats ? String(stats.tracked) : '…'}
          detail={PERIOD_LABEL[period]}
        />
        <Stat
          label="Turned to dust"
          value={stats ? String(stats.dust) : '…'}
          detail={stats ? `${dustShare}% of tracked` : 'Lifecycle stage dust'}
        />
        <Stat
          label="Did not dust"
          value={stats ? String(stats.live) : '…'}
          detail="Still launched, graduated, or ATH"
        />
        <Stat
          label="Reached outbreak"
          value={stats ? String(stats.outbreak) : '…'}
          detail="Linked to an outbreak story"
        />
      </div>

      {stats && stats.tracked > 0 ? (
        <div className="panel p-4">
          <div className="flex h-2 overflow-hidden rounded-full bg-white/10">
            <div className="bg-brand" style={{ width: `${dustShare}%` }} />
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {stats.dust} dust · {stats.live} still live
          </p>
        </div>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Outbreak by source</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {(Object.keys(SOURCE_LABEL) as OutbreakSource[]).map((source) => (
            <Stat
              key={source}
              label={SOURCE_LABEL[source]}
              value={stats ? String(stats.outbreakBySource[source]) : '…'}
              detail="Tokens whose outbreak story used this source"
            />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Median time to dust</h2>
        <p className="text-xs text-muted-foreground">
          Launch to dust, by the furthest story lane. Early includes tokens
          with no story or a controlled story.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(Object.keys(LANE_LABEL) as StoryLane[]).map((lane) => (
            <Stat
              key={lane}
              label={LANE_LABEL[lane]}
              value={stats ? formatDuration(stats.dustMedianHours[lane]) : '…'}
              detail={
                stats
                  ? `${stats.dustByLane[lane]} dusted token${stats.dustByLane[lane] === 1 ? '' : 's'}`
                  : 'Waiting for dust timestamps'
              }
            />
          ))}
        </div>
      </section>
    </div>
  )
}
