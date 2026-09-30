import { useState } from 'react'
import { LifecycleChip } from '#/components/pulse/LifecycleChip'
import { SourceBadge } from '#/components/feed/SourceBadge'
import { HASTUR_LAUNCH_DND } from '#/components/pulse/AdminCoinRail'
import { loreTypeLabel, type LoreType } from '#/modules/index/lore'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import { launchDisplayName } from '#/modules/chain/enrich'
import { seenUpdatedLabel } from '#/modules/ingest/trends'
import type { NarrativeCard } from '#/data/types'
import { cn } from '#/lib/cn'

const stageTone = {
  early: 'bg-signal/15 text-signal',
  forming: 'bg-cool/15 text-cool',
  accelerating: 'bg-brand/15 text-brand',
} as const

const stageLabel = {
  early: 'Early',
  forming: 'Forming',
  accelerating: 'Accelerating',
} as const

/** Narrative feed card — story first, then Attention / Gap / Velocity. */
export function FeedCard({
  narrative,
  onOpen,
  onJumpToCoin,
  onDropLaunch,
  highlighted,
}: {
  narrative: NarrativeCard
  onOpen: () => void
  onJumpToCoin?: (launchId: string) => void
  /** Admin: drag a coin from the rail onto this card to pin-match. */
  onDropLaunch?: (launchId: string) => void
  highlighted?: boolean
}) {
  const meta =
    narrative.source_meta?.length > 0
      ? narrative.source_meta
      : narrative.sources.map((source) => ({ source, live: false }))

  const launches = narrative.launches.filter((l) => !isDemoLaunch(l))
  const [dragOver, setDragOver] = useState(false)

  return (
    <article
      id={`narrative-${narrative.id}`}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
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
        'panel panel-hover rise w-full cursor-pointer scroll-mt-4 p-4 text-left md:p-5',
        highlighted &&
          'ring-2 ring-brand/70 ring-offset-2 ring-offset-background',
        dragOver && 'ring-2 ring-brand/80 bg-brand/5',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="capitalize">{narrative.category}</span>
          <span className="opacity-40">·</span>
          <span
            title={`First seen ${narrative.created_at ?? narrative.updated_at} · Last update ${narrative.updated_at}`}
          >
            {seenUpdatedLabel(
              narrative.created_at ?? narrative.updated_at,
              narrative.updated_at,
            )}
          </span>
          {narrative.lore_type ? (
            <>
              <span className="opacity-40">·</span>
              <span>{loreTypeLabel(narrative.lore_type as LoreType)}</span>
            </>
          ) : null}
        </div>
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide',
            stageTone[narrative.stage],
          )}
        >
          {stageLabel[narrative.stage]}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {meta.map((m) => (
          <SourceBadge key={m.source} source={m.source} live={m.live} />
        ))}
      </div>

      <h3 className="mt-3 text-lg font-semibold tracking-tight md:text-xl">
        {narrative.title}
      </h3>
      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
        {narrative.thesis}
      </p>

      {narrative.coin_hook ? (
        <p className="mt-2 text-sm">
          <span className="text-muted-foreground">Coin hook · </span>
          <span className="font-semibold text-brand">{narrative.coin_hook}</span>
          {typeof narrative.lore_score === 'number' ? (
            <span className="ml-2 text-xs text-muted-foreground">
              lore {narrative.lore_score}
            </span>
          ) : null}
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-3 gap-2">
        <ScorePill
          label="Attention"
          value={narrative.attention}
          hint="Mindshare"
          tone="amber"
        />
        <ScorePill
          label="Gap"
          value={narrative.gap}
          hint="Buzz − market"
          tone="cool"
        />
        <ScorePill
          label="Velocity"
          value={narrative.velocity}
          hint="ΔAttention"
          tone="signal"
        />
      </div>

      {launches.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="self-center text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
            Launched
          </span>
          {launches.slice(0, 4).map((l) => {
            const d = launchDisplayName(l)
            if (!onJumpToCoin) {
              return (
                <LifecycleChip
                  key={l.id}
                  stage={l.lifecycle_stage}
                  symbol={d.unpaired ? 'NEW' : d.ticker}
                  venue={l.venue}
                />
              )
            }
            return (
              <button
                key={l.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onJumpToCoin(l.id)
                }}
                className="rounded-full outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand/60"
              >
                <LifecycleChip
                  stage={l.lifecycle_stage}
                  symbol={d.unpaired ? 'NEW' : d.ticker}
                  venue={l.venue}
                />
              </button>
            )
          })}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          {onDropLaunch
            ? 'Drop a token here to match — or wait for auto-match.'
            : 'No matching pump.fun / Pons launch yet — open gap.'}
        </p>
      )}
    </article>
  )
}

function ScorePill({
  label,
  value,
  hint,
  tone,
}: {
  label: string
  value: number
  hint: string
  tone: 'amber' | 'cool' | 'signal'
}) {
  const valueClass =
    tone === 'amber'
      ? 'text-brand'
      : tone === 'cool'
        ? 'text-cool'
        : 'text-signal'
  return (
    <div className="rounded-2xl border border-white/8 bg-black/30 px-3 py-2.5">
      <div className="label-xs !normal-case tracking-wide opacity-80">
        {label}
      </div>
      <div className={cn('num mt-0.5 text-2xl font-bold', valueClass)}>
        {value}
      </div>
      <div className="mt-0.5 text-[10px] text-muted-foreground">{hint}</div>
    </div>
  )
}
