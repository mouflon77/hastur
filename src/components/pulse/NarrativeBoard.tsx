import { useState } from 'react'
import { HASTUR_LAUNCH_DND } from '#/components/pulse/AdminCoinRail'
import { VenueLogo } from '#/components/pulse/VenueLogo'
import { launchDisplayName } from '#/modules/chain/enrich'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import { ageLabel } from '#/modules/ingest/trends'
import type { Launch, NarrativeCard, PostKind } from '#/data/types'
import { defaultCoverSrc } from '#/lib/postCover'
import { formatSentiment } from '#/lib/sentiment'
import { cn } from '#/lib/cn'

export type NarrativeLane = 'early' | 'forming' | 'outbreak'

const LANE_PAGE_SIZE = 8

const LANES: Array<{
  id: NarrativeLane
  label: string
  hint: string
  accent: string
}> = [
  {
    id: 'early',
    label: 'Early',
    hint: 'Stories still early, and not an outbreak',
    accent: 'bg-signal',
  },
  {
    id: 'forming',
    label: 'Forming',
    hint: 'Forming or accelerating, and not an outbreak',
    accent: 'bg-cool',
  },
  {
    id: 'outbreak',
    label: 'Outbreak',
    hint: 'R0 outbreak only',
    accent: 'bg-red-500',
  },
]

/** Outbreak wins, so a story sits in one column. */
export function narrativeLane(narrative: NarrativeCard): NarrativeLane {
  if (narrative.sentiment_band === 'outbreak') return 'outbreak'
  if (narrative.stage === 'forming' || narrative.stage === 'accelerating') {
    return 'forming'
  }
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
  if (usd == null || !Number.isFinite(usd) || usd <= 0) return '—'
  if (usd >= 1_000_000_000) return `$${(usd / 1_000_000_000).toFixed(2)}B`
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`
  return `$${usd.toFixed(0)}`
}

function compactAge(iso: string): string {
  return ageLabel(iso).replace(' ago', '').replace('just now', 'now')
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
          <section key={lane.id} className="flex flex-col">
            <header className="mb-2 flex items-center gap-2 px-1">
              <span className={cn('h-2 w-2 shrink-0 rounded-full', lane.accent)} />
              <h2 className="text-sm font-semibold tracking-tight" title={lane.hint}>
                {lane.label}
              </h2>
              <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                {items.length}
              </span>
              {pageCount > 1 ? (
                <div className="ml-auto flex items-center gap-1">
                  {Array.from({ length: pageCount }, (_, index) => {
                    const n = index + 1
                    const on = n === page
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-label={`${lane.label} page ${n}`}
                        aria-current={on ? 'page' : undefined}
                        onClick={() =>
                          setPageByLane((prev) => ({ ...prev, [lane.id]: n }))
                        }
                        className={cn(
                          'min-w-6 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums',
                          on
                            ? 'bg-white/12 text-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {n}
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
        'panel flex w-full items-center gap-2.5 p-2.5 text-left transition-colors hover:border-white/20',
        dragOver && 'border-brand/70 bg-brand/10',
      )}
    >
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
          {launch ? <VenueLogo venue={launch.venue} size={12} /> : null}
          <span className="truncate">
            {display ? narrative.title : 'No matching coin yet'}
          </span>
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span
          className={cn(
            'block text-[13px] font-semibold tabular-nums',
            dust ? 'text-red-400' : 'text-foreground',
          )}
        >
          {money(launch?.final_mcap_usd ?? null)}
        </span>
        <span className="block text-[11px] text-muted-foreground tabular-nums">
          R0 {formatSentiment('r0', narrative.r0)}
        </span>
      </span>
    </button>
  )
}
