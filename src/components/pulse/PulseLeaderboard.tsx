import { Columns3, Flame, List, Trophy } from 'lucide-react'
import { useState } from 'react'
import { HASTUR_LAUNCH_DND } from '#/components/pulse/AdminCoinRail'
import {
  narrativeLane,
  type NarrativeLane,
} from '#/components/pulse/NarrativeBoard'
import { NarrativeMark } from '#/components/pulse/NarrativeMark'
import { StageMoveCapsule } from '#/components/pulse/StageMoveCapsule'
import { VenueLogo } from '#/components/pulse/VenueLogo'
import { WatchHeart } from '#/components/pulse/WatchHeart'
import type { Launch, NarrativeCard } from '#/data/types'
import { cn } from '#/lib/cn'
import {
  cardAthFdv,
  cardBestAthLaunch,
  cardPeakR0,
  type LeaderboardMetric,
  type LeaderboardWindow,
} from '#/lib/leaderboard'
import {
  formatSentiment,
  FRINGE_TIP,
  R0_TIP,
  SIGNAL_TIP,
  VELOCITY_TIP,
} from '#/lib/sentiment'
import type { StoryLane } from '#/lib/tokenAnalytics'
import { launchDisplayName } from '#/modules/chain/enrich'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import { ageLabel } from '#/modules/ingest/trends'

const LANE_PAGE_SIZE = 10
const LIST_PAGE_SIZE = 25
const LB_VIEW_KEY = 'hastur-leaderboard-layout'

export type LeaderboardLayout = 'list' | 'columns'

const LANES: Array<{
  id: NarrativeLane
  label: string
  hint: string
  accent: string
  borderTone: string
  pillTone: string
}> = [
  {
    id: 'early',
    label: 'Early',
    hint: 'R₀ under 1 (or unscored)',
    accent: 'bg-signal',
    borderTone:
      'border-signal/45 border-l-4 border-l-signal hover:border-signal/70',
    pillTone: 'border-signal/35 bg-signal/12 text-signal',
  },
  {
    id: 'forming',
    label: 'Forming',
    hint: 'R₀ from 1 to 2',
    accent: 'bg-cool',
    borderTone: 'border-cool/45 border-l-4 border-l-cool hover:border-cool/70',
    pillTone: 'border-cool/35 bg-cool/12 text-cool',
  },
  {
    id: 'outbreak',
    label: 'Outbreak',
    hint: 'R₀ above 2',
    accent: 'bg-red-500',
    borderTone:
      'border-red-500/50 border-l-4 border-l-red-500 hover:border-red-500/75',
    pillTone: 'border-red-500/40 bg-red-500/15 text-red-400',
  },
]

const LANE_META: Record<NarrativeLane, (typeof LANES)[number]> = {
  early: LANES[0],
  forming: LANES[1],
  outbreak: LANES[2],
}

const WINDOWS: Array<{
  id: LeaderboardWindow
  label: string
  sub: string
}> = [
  { id: '6h', label: '6h', sub: 'Last 6 hours' },
  { id: '12h', label: '12h', sub: 'Last 12 hours' },
  { id: '1d', label: 'Day', sub: 'Last 24 hours' },
  { id: '1w', label: 'Week', sub: 'Last 7 days' },
  { id: '1m', label: 'Month', sub: 'Last 30 days' },
]

function money(usd: number | null): string {
  if (usd == null || !Number.isFinite(usd) || usd <= 0) return ''
  if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`
  return `$${usd.toFixed(0)}`
}

function compactAge(iso: string): string {
  return ageLabel(iso).replace(' ago', '').replace('just now', 'now')
}

function leadLaunchForMetric(
  narrative: NarrativeCard,
  metric: LeaderboardMetric,
): Launch | null {
  if (metric === 'ath') {
    const byAth = cardBestAthLaunch(narrative)
    if (byAth) return byAth
  }
  const real = narrative.launches.filter((l) => !isDemoLaunch(l))
  const live = real.filter((l) => l.lifecycle_stage !== 'dust')
  const pool = live.length > 0 ? live : real
  return (
    [...pool].sort(
      (a, b) =>
        (b.ath_fdv_usd ?? b.final_fdv_usd ?? 0) -
        (a.ath_fdv_usd ?? a.final_fdv_usd ?? 0),
    )[0] ?? null
  )
}

function pageSlots(page: number, pageCount: number): Array<number | 'gap'> {
  if (pageCount <= 5) {
    return Array.from({ length: pageCount }, (_, index) => index + 1)
  }
  const keep = new Set<number>([1, pageCount, page, page - 1, page + 1])
  if (page <= 3) {
    keep.add(2)
    keep.add(3)
    keep.add(4)
  }
  if (page >= pageCount - 2) {
    keep.add(pageCount - 1)
    keep.add(pageCount - 2)
    keep.add(pageCount - 3)
  }
  const sorted = [...keep]
    .filter((n) => n >= 1 && n <= pageCount)
    .sort((a, b) => a - b)
  const slots: Array<number | 'gap'> = []
  for (const n of sorted) {
    const prev = slots[slots.length - 1]
    if (typeof prev === 'number' && n - prev > 1) slots.push('gap')
    slots.push(n)
  }
  return slots
}

export type RankedNarrative = {
  rank: number
  narrative: NarrativeCard
}

export function PulseLeaderboard({
  narratives,
  metric,
  window,
  updatedAt,
  loading,
  onMetricChange,
  onWindowChange,
  onOpen,
  onDropLaunch,
  watchedIds,
  watchLanes,
  onToggleWatch,
}: {
  narratives: NarrativeCard[]
  metric: LeaderboardMetric
  window: LeaderboardWindow
  updatedAt: string | null
  loading?: boolean
  onMetricChange: (next: LeaderboardMetric) => void
  onWindowChange: (next: LeaderboardWindow) => void
  onOpen: (narrative: NarrativeCard) => void
  onDropLaunch?: (narrativeId: string, launchId: string) => void
  watchedIds?: string[]
  watchLanes?: Record<string, StoryLane>
  onToggleWatch?: (id: string, lane: NarrativeLane) => void
}) {
  const watched = new Set(watchedIds ?? [])
  const [viewMode, setViewMode] = useState<LeaderboardLayout>(() => {
    if (typeof localStorage === 'undefined') return 'list'
    const saved = localStorage.getItem(LB_VIEW_KEY)
    if (saved === 'list' || saved === 'columns') return saved
    return 'list'
  })
  const [listPage, setListPage] = useState(1)
  const [pageByLane, setPageByLane] = useState<Record<NarrativeLane, number>>({
    early: 1,
    forming: 1,
    outbreak: 1,
  })

  // For single list mode when metric === 'r0' (or in general), ensure items are ranked cleanly
  const rankedList: RankedNarrative[] = narratives.map((narrative, idx) => ({
    rank: idx + 1,
    narrative,
  }))

  const grouped: Record<NarrativeLane, RankedNarrative[]> = {
    early: [],
    forming: [],
    outbreak: [],
  }

  for (const entry of rankedList) {
    const lane = narrativeLane(entry.narrative)
    grouped[lane].push(entry)
  }

  function handleMetric(next: LeaderboardMetric) {
    setListPage(1)
    setPageByLane({ early: 1, forming: 1, outbreak: 1 })
    onMetricChange(next)
  }

  function handleWindow(next: LeaderboardWindow) {
    setListPage(1)
    setPageByLane({ early: 1, forming: 1, outbreak: 1 })
    onWindowChange(next)
  }

  function handleViewMode(next: LeaderboardLayout) {
    setViewMode(next)
    setListPage(1)
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LB_VIEW_KEY, next)
    }
  }

  const listPageCount = Math.max(
    1,
    Math.ceil(rankedList.length / LIST_PAGE_SIZE),
  )
  const activeListPage = Math.min(listPage, listPageCount)
  const visibleList = rankedList.slice(
    (activeListPage - 1) * LIST_PAGE_SIZE,
    activeListPage * LIST_PAGE_SIZE,
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Leaderboard metric"
            className="inline-flex items-center rounded-full border border-white/10 bg-black/40 p-0.5"
          >
            <button
              type="button"
              onClick={() => handleMetric('r0')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors',
                metric === 'r0'
                  ? 'bg-signal text-black shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Flame className="h-3.5 w-3.5" />
              R₀ Reached
            </button>
            <button
              type="button"
              onClick={() => handleMetric('ath')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors',
                metric === 'ath'
                  ? 'bg-brand text-black shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Trophy className="h-3.5 w-3.5" />
              ATH Reached
            </button>
          </div>

          <div
            role="group"
            aria-label="Leaderboard timeframe"
            className="flex flex-wrap items-center gap-1.5"
          >
            {WINDOWS.map((w) => (
              <button
                key={w.id}
                type="button"
                title={w.sub}
                onClick={() => handleWindow(w.id)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-bold tracking-wide transition-colors',
                  window === w.id
                    ? 'border-brand/45 bg-brand/15 text-brand'
                    : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
                )}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">
              Top {narratives.length}
            </span>
            <span>·</span>
            <span>
              {metric === 'ath'
                ? 'Coin-matched stories ranked by peak FDV'
                : 'Stories ranked by peak R₀'}
            </span>
            {updatedAt ? (
              <>
                <span>·</span>
                <span title={updatedAt}>Updated {compactAge(updatedAt)}</span>
              </>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Leaderboard layout"
            className="inline-flex items-center rounded-full border border-white/10 bg-black/40 p-0.5"
          >
            <button
              type="button"
              title="Single ranked list with stage border colors"
              onClick={() => handleViewMode('list')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tracking-wide transition-colors',
                viewMode === 'list'
                  ? 'bg-white/15 text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <List className="h-3.5 w-3.5" />
              Single List
            </button>
            <button
              type="button"
              title="Split into Early, Forming, and Outbreak columns"
              onClick={() => handleViewMode('columns')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold tracking-wide transition-colors',
                viewMode === 'columns'
                  ? 'bg-white/15 text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Columns3 className="h-3.5 w-3.5" />3 Columns
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'list' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">
                Stage border key:
              </span>
              {LANES.map((lane) => (
                <span
                  key={lane.id}
                  title={lane.hint}
                  className="inline-flex items-center gap-1.5"
                >
                  <span
                    className={cn('h-2.5 w-2.5 rounded-full', lane.accent)}
                  />
                  <span className="font-medium text-foreground/90">
                    {lane.label}
                  </span>
                  <span className="text-[11px] opacity-75">
                    ({grouped[lane.id].length})
                  </span>
                </span>
              ))}
            </div>

            {listPageCount > 1 ? (
              <div className="flex items-center gap-1">
                <span className="mr-1 text-[11px] text-muted-foreground">
                  Page {activeListPage} of {listPageCount}
                </span>
                {pageSlots(activeListPage, listPageCount).map((slot, index) => {
                  if (slot === 'gap') {
                    return (
                      <span
                        key={`list-gap-${index}`}
                        aria-hidden
                        className="px-0.5 text-[11px] font-bold text-muted-foreground"
                      >
                        …
                      </span>
                    )
                  }
                  const on = slot === activeListPage
                  return (
                    <button
                      key={slot}
                      type="button"
                      aria-label={`Leaderboard page ${slot}`}
                      aria-current={on ? 'page' : undefined}
                      onClick={() => setListPage(slot)}
                      className={cn(
                        'min-w-6 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums',
                        on
                          ? 'bg-white/12 text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {slot}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            {loading && rankedList.length === 0 ? (
              <p className="panel px-4 py-6 text-xs text-muted-foreground">
                Loading leaderboard…
              </p>
            ) : rankedList.length === 0 ? (
              <p className="panel px-4 py-6 text-xs text-muted-foreground">
                {metric === 'ath'
                  ? 'No coin-matched narratives in the top 100 for this window.'
                  : 'No narratives in the top 100 for this window.'}
              </p>
            ) : (
              visibleList.map(({ rank, narrative }) => {
                const laneNow = narrativeLane(narrative)
                const from = watchLanes?.[narrative.id]
                return (
                  <LeaderboardRow
                    key={narrative.id}
                    rank={rank}
                    metric={metric}
                    narrative={narrative}
                    lane={laneNow}
                    showStageBadge
                    watched={watched.has(narrative.id)}
                    stageFrom={from && from !== laneNow ? from : undefined}
                    stageTo={from && from !== laneNow ? laneNow : undefined}
                    onOpen={() => onOpen(narrative)}
                    onToggleWatch={
                      onToggleWatch
                        ? () => onToggleWatch(narrative.id, laneNow)
                        : undefined
                    }
                    onDropLaunch={
                      onDropLaunch
                        ? (launchId) => onDropLaunch(narrative.id, launchId)
                        : undefined
                    }
                  />
                )
              })
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
          {LANES.map((lane) => {
            const items = grouped[lane.id]
            const pageCount = Math.max(
              1,
              Math.ceil(items.length / LANE_PAGE_SIZE),
            )
            const page = Math.min(pageByLane[lane.id], pageCount)
            const visible = items.slice(
              (page - 1) * LANE_PAGE_SIZE,
              page * LANE_PAGE_SIZE,
            )
            return (
              <section key={lane.id} className="flex min-w-0 flex-col">
                <header className="mb-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-1">
                  <span
                    className={cn('h-2 w-2 shrink-0 rounded-full', lane.accent)}
                  />
                  <h2
                    className="shrink-0 text-sm font-semibold tracking-tight"
                    title={lane.hint}
                  >
                    {lane.label}
                  </h2>
                  <span className="shrink-0 text-[11px] font-semibold text-muted-foreground tabular-nums">
                    {items.length}
                  </span>
                  {pageCount > 1 ? (
                    <div className="ml-auto flex min-w-0 items-center gap-0.5">
                      {pageSlots(page, pageCount).map((slot, index) => {
                        if (slot === 'gap') {
                          return (
                            <span
                              key={`gap-${index}`}
                              aria-hidden
                              className="px-0.5 text-[11px] font-bold text-muted-foreground"
                            >
                              …
                            </span>
                          )
                        }
                        const on = slot === page
                        return (
                          <button
                            key={slot}
                            type="button"
                            aria-label={`${lane.label} page ${slot}`}
                            aria-current={on ? 'page' : undefined}
                            onClick={() =>
                              setPageByLane((prev) => ({
                                ...prev,
                                [lane.id]: slot,
                              }))
                            }
                            className={cn(
                              'min-w-6 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums',
                              on
                                ? 'bg-white/12 text-foreground'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {slot}
                          </button>
                        )
                      })}
                    </div>
                  ) : null}
                </header>

                <div className="flex flex-col gap-2">
                  {loading && items.length === 0 ? (
                    <p className="panel px-3 py-6 text-xs text-muted-foreground">
                      Loading leaderboard…
                    </p>
                  ) : items.length === 0 ? (
                    <p className="panel px-3 py-6 text-xs text-muted-foreground">
                      {metric === 'ath'
                        ? `No coin-matched ${lane.label.toLowerCase()} narratives in the top 100 for this window.`
                        : `No ${lane.label.toLowerCase()} narratives in the top 100 for this window.`}
                    </p>
                  ) : (
                    visible.map(({ rank, narrative }) => {
                      const laneNow = narrativeLane(narrative)
                      const from = watchLanes?.[narrative.id]
                      return (
                        <LeaderboardRow
                          key={narrative.id}
                          rank={rank}
                          metric={metric}
                          narrative={narrative}
                          lane={laneNow}
                          watched={watched.has(narrative.id)}
                          stageFrom={
                            from && from !== laneNow ? from : undefined
                          }
                          stageTo={
                            from && from !== laneNow ? laneNow : undefined
                          }
                          onOpen={() => onOpen(narrative)}
                          onToggleWatch={
                            onToggleWatch
                              ? () => onToggleWatch(narrative.id, laneNow)
                              : undefined
                          }
                          onDropLaunch={
                            onDropLaunch
                              ? (launchId) =>
                                  onDropLaunch(narrative.id, launchId)
                              : undefined
                          }
                        />
                      )
                    })
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

const METRIC_TONE = {
  brand: 'border-brand/35 bg-brand/12 text-brand',
  cool: 'border-cool/35 bg-cool/12 text-cool',
  signal: 'border-signal/35 bg-signal/12 text-signal',
} as const

function MetricCapsule({
  icon,
  label,
  tip,
  value,
  tone,
}: {
  icon: string
  label: string
  tip: string
  value: string
  tone: keyof typeof METRIC_TONE
}) {
  return (
    <span
      title={`${label}. ${tip}`}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
        METRIC_TONE[tone],
      )}
    >
      <span
        aria-hidden
        className="inline-block h-3.5 w-3.5 shrink-0 bg-current"
        style={{
          WebkitMaskImage: `url(${icon})`,
          maskImage: `url(${icon})`,
          WebkitMaskSize: 'contain',
          maskSize: 'contain',
          WebkitMaskRepeat: 'no-repeat',
          maskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskPosition: 'center',
        }}
      />
      <span className="sr-only">{label}</span>
      {value}
    </span>
  )
}

function LeaderboardRow({
  rank,
  metric,
  narrative,
  lane,
  showStageBadge,
  onOpen,
  onDropLaunch,
  watched,
  onToggleWatch,
  stageFrom,
  stageTo,
}: {
  rank: number
  metric: LeaderboardMetric
  narrative: NarrativeCard
  lane: NarrativeLane
  showStageBadge?: boolean
  onOpen: () => void
  onDropLaunch?: (launchId: string) => void
  watched?: boolean
  onToggleWatch?: () => void
  stageFrom?: StoryLane
  stageTo?: StoryLane
}) {
  const [dragOver, setDragOver] = useState(false)
  const launch = leadLaunchForMetric(narrative, metric)
  const extra = narrative.launches.filter((l) => !isDemoLaunch(l)).length
  const display = launch ? launchDisplayName(launch) : null
  const dust = launch?.lifecycle_stage === 'dust'
  const when = compactAge(narrative.updated_at)

  const athUsd = cardAthFdv(narrative)
  const athFormatted = money(athUsd > 0 ? athUsd : null)
  const currentFdv = money(launch?.final_fdv_usd ?? null)
  const peakR0 = cardPeakR0(narrative)
  const peakR0Formatted = peakR0 > 0 ? formatSentiment('r0', peakR0) : '—'
  const laneMeta = LANE_META[lane]

  return (
    <div
      className={cn(
        'panel relative flex w-full flex-col gap-2 p-2.5 text-left transition-colors',
        laneMeta.borderTone,
        dragOver && 'border-brand/70 bg-brand/10',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        onDragOver={
          onDropLaunch
            ? (e) => {
                if (![...e.dataTransfer.types].includes(HASTUR_LAUNCH_DND))
                  return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'link'
                setDragOver(true)
              }
            : undefined
        }
        onDragLeave={onDropLaunch ? () => setDragOver(false) : undefined}
        onDrop={
          onDropLaunch
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
                setDragOver(false)
                const launchId = e.dataTransfer.getData(HASTUR_LAUNCH_DND)
                if (launchId) onDropLaunch(launchId)
              }
            : undefined
        }
        className="flex w-full flex-col gap-2 text-left"
      >
        <span className="flex w-full items-start gap-2.5">
          <span
            className={cn(
              'mt-0.5 inline-flex min-w-7 shrink-0 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-extrabold tabular-nums',
              rank === 1
                ? 'border-brand/60 bg-brand/20 text-brand'
                : rank <= 3
                  ? 'border-brand/35 bg-brand/10 text-brand/90'
                  : 'border-white/10 bg-black/35 text-muted-foreground',
            )}
          >
            #{rank}
          </span>

          <NarrativeMark
            kind={narrative.cover?.kind ?? 'news'}
            src={narrative.cover?.src ?? null}
            trend={narrative.trend}
          />

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold tracking-tight">
                {display ? display.title : narrative.title}
              </span>
              {display && !display.unpaired ? (
                <span
                  className={cn(
                    'shrink-0 font-mono text-[11px] font-bold',
                    dust ? 'text-red-400' : 'text-brand',
                  )}
                >
                  ${display.ticker}
                </span>
              ) : null}
              {extra > 1 ? (
                <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">
                  +{extra - 1}
                </span>
              ) : null}
              {showStageBadge ? (
                <span
                  title={laneMeta.hint}
                  className={cn(
                    'shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide',
                    laneMeta.pillTone,
                  )}
                >
                  {laneMeta.label}
                </span>
              ) : null}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="shrink-0 text-signal">{when}</span>
              {launch ? <VenueLogo venue={launch.venue} size={12} /> : null}
              <span className="truncate">
                {display ? narrative.title : 'No matching coin yet'}
              </span>
            </span>
          </span>

          <span className="flex shrink-0 items-center gap-1.5 self-start">
            {metric === 'ath' ? (
              <span className="flex flex-col items-end gap-0.5 leading-none">
                <span
                  title="Peak all-time high FDV reached"
                  className="text-[13px] font-extrabold text-brand tabular-nums"
                >
                  {athFormatted || '—'}
                </span>
                <span className="text-[10px] font-bold tracking-wide text-muted-foreground tabular-nums">
                  {currentFdv ? `Now ${currentFdv}` : 'ATH FDV'}
                </span>
              </span>
            ) : (
              <span className="flex flex-col items-end gap-0.5 leading-none">
                <span
                  title="Peak R₀ reached"
                  className="text-[13px] font-extrabold text-signal tabular-nums"
                >
                  R₀ {peakR0Formatted}
                </span>
                <span className="text-[10px] font-bold tracking-wide text-muted-foreground tabular-nums">
                  {athFormatted ? `ATH ${athFormatted}` : 'Peak R₀'}
                </span>
              </span>
            )}
            {onToggleWatch ? (
              <WatchHeart
                on={Boolean(watched)}
                onToggle={onToggleWatch}
                className="relative z-10 h-7 w-7"
              />
            ) : null}
          </span>
        </span>

        <span
          className={cn(
            'flex flex-wrap gap-1',
            stageFrom && stageTo && 'pr-14',
          )}
        >
          <MetricCapsule
            icon="/brand/metrics/signal.png"
            label="Signal"
            tip={SIGNAL_TIP}
            value={formatSentiment('signal', narrative.s_conv)}
            tone="brand"
          />
          <MetricCapsule
            icon="/brand/metrics/fringe.png"
            label="Fringe"
            tip={FRINGE_TIP}
            value={formatSentiment('fringe', narrative.s_fringe)}
            tone="cool"
          />
          <MetricCapsule
            icon="/brand/metrics/velocity.png"
            label="Velocity"
            tip={VELOCITY_TIP}
            value={formatSentiment('velocity', narrative.v_abn)}
            tone="signal"
          />
          <MetricCapsule
            icon="/brand/metrics/r0.png"
            label="R₀"
            tip={R0_TIP}
            value={formatSentiment('r0', narrative.r0)}
            tone="brand"
          />
        </span>
      </button>

      {stageFrom && stageTo ? (
        <StageMoveCapsule
          from={stageFrom}
          to={stageTo}
          className="absolute right-2 bottom-2 z-10"
        />
      ) : null}
    </div>
  )
}
