import { useState } from 'react'
import type { ReactNode } from 'react'
import { RNought } from '#/components/brand/RNought'
import { LifecycleChip } from '#/components/pulse/LifecycleChip'
import { ShareStory } from '#/components/pulse/ShareStory'
import { WatchHeart } from '#/components/pulse/WatchHeart'
import { NarrativeMark } from '#/components/pulse/NarrativeMark'
import { StageMoveCapsule } from '#/components/pulse/StageMoveCapsule'
import { SourceBadge } from '#/components/feed/SourceBadge'
import { HASTUR_LAUNCH_DND } from '#/components/pulse/AdminCoinRail'
import {
  evaluateMemeFit,
  loreTypeLabel,
  type LoreType,
} from '#/modules/index/lore'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import { launchDisplayName } from '#/modules/chain/enrich'
import { seenUpdatedLabel } from '#/modules/ingest/trends'
import type { NarrativeCard } from '#/data/types'
import { coinMarks } from '#/lib/coinMarks'
import { cn } from '#/lib/cn'
import {
  FRINGE_TIP,
  R0_TIP,
  SIGNAL_TIP,
  VELOCITY_TIP,
  formatSentiment,
  stageForBand,
} from '#/lib/sentiment'
import type { StoryLane } from '#/lib/tokenAnalytics'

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

/** Narrative feed card — story first, then Signal, Fringe, Velocity, and R0. */
export function FeedCard({
  narrative,
  onOpen,
  onJumpToCoin,
  onDropLaunch,
  highlighted,
  watched = false,
  onToggleWatch,
  stageFrom,
  stageTo,
}: {
  narrative: NarrativeCard
  onOpen: () => void
  onJumpToCoin?: (launchId: string) => void
  /** Admin: drag a coin from the rail onto this card to pin-match. */
  onDropLaunch?: (launchId: string) => void
  highlighted?: boolean
  watched?: boolean
  onToggleWatch?: () => void
  stageFrom?: StoryLane
  stageTo?: StoryLane
}) {
  const meta =
    narrative.source_meta?.length > 0
      ? narrative.source_meta
      : narrative.sources.map((source) => ({ source, live: false }))

  const launches = narrative.launches.filter((l) => !isDemoLaunch(l))
  const marks = coinMarks(narrative.launches)
  const memeFit = evaluateMemeFit({
    title: narrative.title,
    body: narrative.thesis,
    loreType: narrative.lore_type,
    coinHook: narrative.coin_hook,
  })
  const [dragOver, setDragOver] = useState(false)
  const rising = narrative.r0_trend === 'up'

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
        'panel panel-hover rise relative w-full cursor-pointer scroll-mt-4 p-4 text-left md:p-5',
        rising &&
          'border-2 border-signal/80 shadow-[0_0_0_1px_rgba(78,213,255,0.25)]',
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
        <div className="flex items-center gap-1.5">
        {onToggleWatch ? (
          <WatchHeart on={watched} onToggle={onToggleWatch} />
        ) : null}
        <ShareStory code={narrative.share_code} />
        <span
          className={cn(
            'rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide',
            stageTone[stageForBand(narrative.sentiment_band) ?? 'early'],
          )}
        >
          {stageLabel[stageForBand(narrative.sentiment_band) ?? 'early']}
        </span>
        {narrative.sentiment_band === 'outbreak' ? (
          <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-red-400">
            Outbreak
          </span>
        ) : null}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {meta.map((m) => (
          <SourceBadge key={m.source} source={m.source} live={m.live} />
        ))}
        {memeFit.label ? (
          <span
            title={memeFit.reason}
            className={cn(
              'rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide',
              memeFit.kind === 'low'
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                : 'border-signal/35 bg-signal/10 text-signal',
            )}
          >
            {memeFit.label}
          </span>
        ) : null}
      </div>

      <div className="mt-3 flex items-start gap-3">
        <NarrativeMark
          kind={narrative.cover?.kind ?? 'news'}
          src={narrative.cover?.src ?? null}
          trend={narrative.trend ?? 'flat'}
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold tracking-tight md:text-xl">
            {narrative.title}
          </h3>
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
            {narrative.thesis}
          </p>
        </div>
      </div>

      {narrative.coin_hook ? (
        <p className="mt-2 text-sm">
          <span className="text-muted-foreground">Coin hook · </span>
          <span className="font-semibold text-brand">{narrative.coin_hook}</span>
        </p>
      ) : null}

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <ScorePill
          label="Signal"
          value={formatSentiment('signal', narrative.s_conv)}
          hint="Convergence"
          tip={SIGNAL_TIP}
          tone="amber"
        />
        <ScorePill
          label="Fringe"
          value={formatSentiment('fringe', narrative.s_fringe)}
          hint={
            narrative.s_fringe != null && narrative.s_fringe > 1
              ? 'Leaked'
              : 'In bubble'
          }
          tip={FRINGE_TIP}
          tone="cool"
        />
        <ScorePill
          label="Velocity"
          value={formatSentiment('velocity', narrative.v_abn)}
          hint="Vs usual pace"
          tip={VELOCITY_TIP}
          tone="signal"
        />
        <ScorePill
          label={<RNought />}
          value={formatSentiment('r0', narrative.r0)}
          hint={
            narrative.sentiment_band === 'outbreak'
              ? 'Outbreak'
              : narrative.sentiment_band === 'endemic'
                ? 'Simmering'
                : narrative.sentiment_band === 'controlled'
                  ? 'Contained'
                  : 'Reproduction'
          }
          tip={R0_TIP}
          tone="amber"
        />
      </div>

      {launches.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="self-center text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
            Launched
          </span>
          {launches.slice(0, 4).map((l) => {
            const d = launchDisplayName(l)
            const mark = marks.get(l.id)
            return (
              <LifecycleChip
                key={l.id}
                stage={l.lifecycle_stage}
                symbol={d.unpaired ? 'NEW' : d.ticker}
                venue={l.venue}
                address={l.address}
                first={mark?.first}
                topFdv={mark?.topFdv}
                onJump={
                  onJumpToCoin
                    ? () => onJumpToCoin(l.id)
                    : undefined
                }
              />
            )
          })}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          {onDropLaunch
            ? 'Drop a token here to match — or wait for auto-match.'
            : 'No matching pump.fun / Pons launch yet.'}
        </p>
      )}

      {stageFrom && stageTo ? (
        <StageMoveCapsule
          from={stageFrom}
          to={stageTo}
          className="absolute right-3 bottom-3 z-10"
        />
      ) : null}
    </article>
  )
}

function ScorePill({
  label,
  value,
  hint,
  tip,
  tone,
}: {
  label: ReactNode
  value: string
  hint: string
  tip: string
  tone: 'amber' | 'cool' | 'signal'
}) {
  const valueClass =
    tone === 'amber'
      ? 'text-brand'
      : tone === 'cool'
        ? 'text-cool'
        : 'text-signal'
  return (
    <div
      className="rounded-2xl border border-white/8 bg-black/30 px-3 py-2.5"
      title={tip}
    >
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
