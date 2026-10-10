import { useState } from 'react'
import { HASTUR_LAUNCH_DND } from '#/components/pulse/AdminCoinRail'
import { VenueLogo } from '#/components/pulse/VenueLogo'
import { launchDisplayName } from '#/modules/chain/enrich'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import { ageLabel } from '#/modules/ingest/trends'
import type { Launch, NarrativeCard, PostKind } from '#/data/types'
import { defaultCoverSrc } from '#/lib/postCover'
import {
  formatSentiment,
  FRINGE_TIP,
  R0_TIP,
  SIGNAL_TIP,
  VELOCITY_TIP,
} from '#/lib/sentiment'
import { SourceBadge } from '#/components/feed/SourceBadge'
import { cn } from '#/lib/cn'

export type NarrativeLane = 'early' | 'forming' | 'outbreak'

const LANE_PAGE_SIZE = 6

const LANES: Array<{
  id: NarrativeLane
  label: string
  hint: string
  accent: string
}> = [
  {
    id: 'early',
    label: 'Early',
    hint: 'First 24 hours. R₀ under 1 stays here, then it archives.',
    accent: 'bg-signal',
  },
  {
    id: 'forming',
    label: 'Forming',
    hint: 'R₀ from 1 to 2. No score means it stays in Early.',
    accent: 'bg-cool',
  },
  {
    id: 'outbreak',
    label: 'Outbreak',
    hint: 'R₀ outbreak only',
    accent: 'bg-red-500',
  },
]

/** Column follows the sentiment band. An unscored story stays in Early. */
export function narrativeLane(narrative: NarrativeCard): NarrativeLane {
  if (narrative.sentiment_band === 'outbreak') return 'outbreak'
  if (narrative.sentiment_band === 'endemic') return 'forming'
  return 'early'
}

function leadLaunch(narrative: NarrativeCard): Launch | null {
  const real = narrative.launches.filter((l) => !isDemoLaunch(l))
  const live = real.filter((l) => l.lifecycle_stage !== 'dust')
  const pool = live.length > 0 ? live : real
  return (
    [...pool].sort(
      (a, b) => (b.final_mcap_usd ?? 0) - (a.final_mcap_usd ?? 0),
    )[0] ?? null
  )
}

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

/** Keep a short run of page numbers so a long lane stays inside the column. */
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

/** Three-column board: Early, Forming, Outbreak. */
export function NarrativeBoard({
  narratives,
  loading,
  onOpen,
  onDropLaunch,
}: {
  narratives: NarrativeCard[]
  loading?: boolean
  onOpen: (narrative: NarrativeCard) => void
  onDropLaunch?: (narrativeId: string, launchId: string) => void
}) {
  const grouped = {
    early: [] as NarrativeCard[],
    forming: [] as NarrativeCard[],
    outbreak: [] as NarrativeCard[],
  }
  for (const narrative of narratives) {
    grouped[narrativeLane(narrative)].push(narrative)
  }
  grouped.outbreak.sort((a, b) => (b.r0 ?? 0) - (a.r0 ?? 0))
  for (const id of ['early', 'forming'] as const) {
    grouped[id].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  }

  const [pageByLane, setPageByLane] = useState<Record<NarrativeLane, number>>({
    early: 1,
    forming: 1,
    outbreak: 1,
  })

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
      {LANES.map((lane) => {
        const items = grouped[lane.id]
        const pageCount = Math.max(1, Math.ceil(items.length / LANE_PAGE_SIZE))
        const page = Math.min(pageByLane[lane.id], pageCount)
        const visible = items.slice(
          (page - 1) * LANE_PAGE_SIZE,
          page * LANE_PAGE_SIZE,
        )
        return (
          <section key={lane.id} className="flex min-w-0 flex-col">
            <header className="mb-2 flex min-w-0 items-center gap-2 px-1">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', lane.accent)} />
              <h2 className="shrink-0 text-sm font-semibold tracking-tight" title={lane.hint}>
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
                          setPageByLane((prev) => ({ ...prev, [lane.id]: slot }))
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
                <p className="panel px-3 py-6 text-xs text-muted-foreground">Loading…</p>
              ) : items.length === 0 ? (
                <p className="panel px-3 py-6 text-xs text-muted-foreground">
                  Nothing in {lane.label.toLowerCase()} on the live board.
                </p>
              ) : (
                visible.map((narrative) => (
                  <BoardRow
                    key={narrative.id}
                    narrative={narrative}
                    onOpen={() => onOpen(narrative)}
                    onDropLaunch={
                      onDropLaunch
                        ? (launchId) => onDropLaunch(narrative.id, launchId)
                        : undefined
                    }
                  />
                ))
              )}
            </div>
          </section>
        )
      })}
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

function CoverImage({
  kind,
  src,
  alt,
}: {
  kind: PostKind
  src: string | null
  alt: string
}) {
  const fallback = defaultCoverSrc(kind)
  const [failed, setFailed] = useState(false)
  const shown = !failed && src ? src : fallback
  return (
    <img
      src={shown}
      alt={alt}
      className="h-12 w-12 shrink-0 rounded-lg bg-black/40 object-cover"
      onError={() => setFailed(true)}
    />
  )
}

function BoardRow({
  narrative,
  onOpen,
  onDropLaunch,
}: {
  narrative: NarrativeCard
  onOpen: () => void
  onDropLaunch?: (launchId: string) => void
}) {
  const [dragOver, setDragOver] = useState(false)
  const launch = leadLaunch(narrative)
  const extra = narrative.launches.filter((l) => !isDemoLaunch(l)).length
  const display = launch ? launchDisplayName(launch) : null
  const dust = launch?.lifecycle_stage === 'dust'
  const when = compactAge(narrative.updated_at)
  const mcap = money(launch?.final_mcap_usd ?? null)

  return (
    <button
      type="button"
      onClick={onOpen}
      onDragOver={
        onDropLaunch
          ? (e) => {
              if (![...e.dataTransfer.types].includes(HASTUR_LAUNCH_DND)) return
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
      className={cn(
        'panel flex w-full flex-col gap-2 p-2.5 text-left transition-colors hover:border-white/20',
        dragOver && 'border-brand/70 bg-brand/10',
      )}
    >
      <span className="flex w-full items-center gap-2.5">
        <CoverImage
          kind={narrative.cover?.kind ?? 'news'}
          src={narrative.cover?.src ?? null}
          alt=""
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-1.5">
            <span className="truncate text-[13px] font-semibold tracking-tight">
              {display ? display.title : narrative.title}
            </span>
            {display && !display.unpaired ? (
              <span
                className={cn(
                  'shrink-0 font-mono text-[11px] font-bold',
                  dust ? 'text-red-400' : 'text-muted-foreground',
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
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className="shrink-0 text-signal">{when}</span>
            {narrative.source_meta?.some((meta) => meta.source === 'reddit') ? (
              <span className="shrink-0">
                <SourceBadge source="reddit" live />
              </span>
            ) : null}
            {launch ? <VenueLogo venue={launch.venue} size={12} /> : null}
            <span className="truncate">
              {display ? narrative.title : 'No matching coin yet'}
            </span>
          </span>
        </span>
        {mcap ? (
          <span
            className={cn(
              'shrink-0 text-[13px] font-semibold tabular-nums',
              dust ? 'text-red-400' : 'text-foreground',
            )}
          >
            {mcap}
          </span>
        ) : null}
      </span>
      <span className="flex flex-wrap gap-1">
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
  )
}
