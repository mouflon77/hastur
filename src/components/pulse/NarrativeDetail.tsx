import { X } from 'lucide-react'
import { ContractLink } from '#/components/pulse/ContractLink'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import type { ReactNode } from 'react'
import { RNought } from '#/components/brand/RNought'
import { SourceBadge } from '#/components/feed/SourceBadge'
import { NarrativeMark } from '#/components/pulse/NarrativeMark'
import { PriceMentionsChart } from '#/components/pulse/PriceMentionsChart'
import { BridgeGraph } from '#/components/pulse/BridgeGraph'
import { StoryLinkList } from '#/components/pulse/StoryLinkList'
import { ShareStory } from '#/components/pulse/ShareStory'
import { WatchHeart } from '#/components/pulse/WatchHeart'
import {
  FRINGE_TIP,
  R0_TIP,
  SIGNAL_TIP,
  VELOCITY_TIP,
  formatSentiment,
} from '#/lib/sentiment'
import {
  evaluateMemeFit,
  loreTypeLabel,
  type LoreType,
} from '#/modules/index/lore'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import { launchDisplayName } from '#/modules/chain/enrich'
import type { NarrativeOverlay } from '#/modules/index/overlay'
import { type PulseView } from '#/lib/pulseShelf'
import { getNarrativeOverlayFn } from '#/server/overlay'
import {
  attachNarrativeLaunchByQueryFn,
  attachNarrativeLaunchFn,
  detachNarrativeLaunchFn,
  searchNarrativeCoinsFn,
} from '#/server/pulse'
import type { NarrativeCard } from '#/data/types'
import { coinMarks } from '#/lib/coinMarks'
import { cn } from '#/lib/cn'

type SearchHit = Awaited<
  ReturnType<typeof searchNarrativeCoinsFn>
>['hits'][number]

export function NarrativeDetail({
  narrative,
  onClose,
  onNarrativeChange,
  isAdmin = false,
  view = 'latest',
  watched = false,
  onToggleWatch,
}: {
  narrative: NarrativeCard
  onClose: () => void
  onNarrativeChange?: (next: NarrativeCard) => void
  isAdmin?: boolean
  view?: PulseView
  watched?: boolean
  onToggleWatch?: () => void
}) {
  const loadOverlay = useServerFn(getNarrativeOverlayFn)
  const searchCoins = useServerFn(searchNarrativeCoinsFn)
  const attachLaunch = useServerFn(attachNarrativeLaunchFn)
  const detachLaunch = useServerFn(detachNarrativeLaunchFn)
  const attachByQuery = useServerFn(attachNarrativeLaunchByQueryFn)

  const [card, setCard] = useState(narrative)
  const [selectedLaunchId, setSelectedLaunchId] = useState<string | null>(
    narrative.launches[0]?.id ?? null,
  )
  const [overlay, setOverlay] = useState<NarrativeOverlay | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [query, setQuery] = useState('')
  const [pinChoices, setPinChoices] = useState<Array<{
    id: string
    symbol: string
    name: string
    address: string
    venue: string
    chain: string
  }> | null>(null)

  const primary =
    card.launches.find((l) => l.id === selectedLaunchId) ??
    card.launches[0] ??
    null
  const fetchLivePrice = Boolean(primary && !isDemoLaunch(primary))
  const memeFit = evaluateMemeFit({
    title: card.title,
    body: card.thesis,
    loreType: card.lore_type,
    coinHook: card.coin_hook,
  })
  void view

  useEffect(() => {
    setCard(narrative)
    setSelectedLaunchId((prev) => {
      if (prev && narrative.launches.some((l) => l.id === prev)) return prev
      return narrative.launches[0]?.id ?? null
    })
    setHits(null)
  }, [narrative])

  useEffect(() => {
    let cancelled = false
    let first = true
    async function load() {
      if (first) setLoading(true)
      const timer = window.setTimeout(() => {
        if (cancelled || !first) return
        setLoading(false)
      }, 12000)
      try {
        const data = await loadOverlay({
          data: {
            narrativeId: card.id,
            launchId: primary?.id ?? null,
            fetchLivePrice,
          },
        })
        window.clearTimeout(timer)
        if (cancelled) return
        setOverlay(data)
        if (data.spread && first) {
          applyCard({
            ...card,
            s_conv: data.spread.s_conv,
            s_fringe: data.spread.s_fringe,
            v_abn: data.spread.v_abn,
            r0: data.spread.r0,
            sentiment_band: data.spread.sentiment_band,
            bridge: data.spread.bridge,
          })
        }
      } catch {
        if (!cancelled && first) setOverlay(null)
      } finally {
        window.clearTimeout(timer)
        if (!cancelled && first) setLoading(false)
        first = false
      }
    }
    void load()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return
      void load()
    }, 60_000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
    // applyCard is stable enough for the open-story refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id, primary?.id, loadOverlay, fetchLivePrice])

  function applyCard(next: NarrativeCard) {
    setCard(next)
    onNarrativeChange?.(next)
    if (selectedLaunchId && !next.launches.some((l) => l.id === selectedLaunchId)) {
      setSelectedLaunchId(next.launches[0]?.id ?? null)
    }
  }

  function onFindMore() {
    setMessage(null)
    start(async () => {
      try {
        const r = await searchCoins({ data: { narrativeId: card.id } })
        setHits(r.hits)
        setMessage(
          r.hits.length
            ? `Found ${r.hits.length} candidate(s) — pin any that belong.`
            : 'No candidates scored — try pasting a CA below.',
        )
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Search failed')
      }
    })
  }

  function onAttach(launchId: string) {
    setMessage(null)
    start(async () => {
      try {
        const next = await attachLaunch({
          data: { narrativeId: card.id, launchId },
        })
        applyCard(next)
        setSelectedLaunchId(launchId)
        setHits((prev) =>
          prev?.map((h) =>
            h.launchId === launchId ? { ...h, linked: true, pinned: true } : h,
          ) ?? null,
        )
        setMessage('Pinned to this lore — survives rematch.')
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Attach failed')
      }
    })
  }

  function onDetach(launchId: string, trainWrong = false) {
    setMessage(null)
    start(async () => {
      try {
        const next = await detachLaunch({
          data: { narrativeId: card.id, launchId, trainWrong },
        })
        applyCard(next)
        setHits((prev) =>
          prev?.map((h) =>
            h.launchId === launchId ? { ...h, linked: false, pinned: false } : h,
          ) ?? null,
        )
        setMessage(
          trainWrong
            ? 'Removed and trained Match Lab (wrong link).'
            : 'Removed from this lore.',
        )
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Detach failed')
      }
    })
  }

  function onAttachQuery(launchId?: string) {
    setMessage(null)
    const q = query.trim()
    if (!q && !launchId) return
    start(async () => {
      try {
        const result = await attachByQuery({
          data: {
            narrativeId: card.id,
            query: q || 'pick',
            launchId,
          },
        })
        if (result.status === 'ambiguous') {
          setPinChoices(result.candidates)
          setMessage(
            `Multiple coins for that ticker — pick Solana or Robinhood:`,
          )
          return
        }
        setPinChoices(null)
        applyCard(result.narrative)
        const added = result.narrative.launches.find((l) => {
          if (launchId) return l.id === launchId
          const sym = q.replace(/^\$/, '').toUpperCase()
          return (
            l.symbol.toUpperCase() === sym ||
            l.address === q ||
            l.address.toLowerCase() === q.toLowerCase()
          )
        })
        if (added) setSelectedLaunchId(added.id)
        setQuery('')
        setMessage(
          `Pinned $${added?.symbol ?? 'coin'} (${added?.chain ?? '?'}) to this lore.`,
        )
      } catch (e) {
        setPinChoices(null)
        setMessage(e instanceof Error ? e.message : 'Attach failed')
      }
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="narrative-detail-title"
      onClick={onClose}
    >
      <div
        className="panel max-h-[92vh] w-full max-w-4xl overflow-y-auto p-5 shadow-[0_24px_80px_rgba(0,0,0,0.65)] md:p-7"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex min-w-0 w-full items-start gap-3">
            <NarrativeMark
              kind={card.cover?.kind ?? 'news'}
              src={card.cover?.src ?? null}
              trend={card.trend ?? 'flat'}
            />
            <div className="min-w-0">
            <p className="label-xs mb-2 text-brand">Price vs virality</p>
            <h2
              id="narrative-detail-title"
              className="text-2xl font-bold tracking-tight md:text-3xl"
            >
              {card.title}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{card.thesis}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {(card.source_meta?.length
                ? card.source_meta
                : card.sources.map((source) => ({ source, live: false }))
              ).map((m) => (
                <SourceBadge key={m.source} source={m.source} live={m.live} />
              ))}
              {card.lore_type ? (
                <span className="text-muted-foreground">
                  {loreTypeLabel(card.lore_type as LoreType)}
                </span>
              ) : null}
              {memeFit.label ? (
                <span
                  title={memeFit.reason}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide',
                    memeFit.kind === 'low'
                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                      : 'border-signal/35 bg-signal/10 text-signal',
                  )}
                >
                  {memeFit.label}
                </span>
              ) : null}
            </div>
            {card.coin_hook ? (
              <p className="mt-2 text-sm">
                <span className="text-muted-foreground">What people would tokenize · </span>
                <span className="font-semibold text-brand">{card.coin_hook}</span>
              </p>
            ) : null}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {onToggleWatch ? (
              <WatchHeart on={watched} onToggle={onToggleWatch} />
            ) : null}
            <ShareStory code={card.share_code} />
          <button
            type="button"
            onClick={onClose}
            className="btn-glass shrink-0 p-2"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
          </div>
        </div>
        </div>

        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          <Stat
            label="Signal"
            hint="convergence"
            tip={SIGNAL_TIP}
            value={formatSentiment('signal', card.s_conv)}
          />
          <Stat
            label="Fringe"
            hint={card.s_fringe != null && card.s_fringe > 1 ? 'leaked' : 'in bubble'}
            tip={FRINGE_TIP}
            value={formatSentiment('fringe', card.s_fringe)}
          />
          <Stat
            label="Velocity"
            hint="vs usual pace"
            tip={VELOCITY_TIP}
            value={formatSentiment('velocity', card.v_abn)}
          />
          <Stat
            label={<RNought />}
            hint={
              card.sentiment_band === 'outbreak'
                ? 'outbreak'
                : card.sentiment_band === 'endemic'
                  ? 'simmering'
                  : card.sentiment_band === 'controlled'
                    ? 'contained'
                    : 'reproduction'
            }
            tip={R0_TIP}
            value={formatSentiment('r0', card.r0)}
          />
        </div>

        <div className="mb-4 grid gap-4 border-t border-white/6 pt-4 md:grid-cols-2">
          <StoryLinkList
            title="Sources"
            hint="The news and posts this story is built from."
            items={overlay?.storyLinks ?? []}
            empty={loading ? 'Loading sources…' : 'No linked sources yet.'}
          />
          <StoryLinkList
            title="More on this subject"
            hint="Other stored coverage of this same situation. A shared name is not enough."
            items={overlay?.relatedLinks ?? []}
            empty={
              loading
                ? 'Looking for more coverage…'
                : 'No other stored coverage is about this same situation yet.'
            }
          />
        </div>

        <div className="mb-4 border-t border-white/6 pt-4">
          <h3
            className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            title="Each column is one element. A gold line is social meeting news. A thicker line is more impressions. Two news outlets do not line to each other."
          >
            Bridge
          </h3>
          {loading ? (
            <p className="text-xs text-muted-foreground">Loading posts…</p>
          ) : (
            <BridgeGraph posts={overlay?.posts ?? []} />
          )}
        </div>

        {/* Linked coins — admin match / pin controls */}
        {isAdmin ? (
        <div className="mb-4 border-t border-white/6 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Tokens on this lore
            </h3>
            <button
              type="button"
              className="btn-glass text-[11px]"
              disabled={pending}
              onClick={onFindMore}
            >
              {pending ? 'Searching…' : 'Find more coins'}
            </button>
          </div>

          {card.launches.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">
              None linked yet — search candidates or paste a CA below.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {card.launches.map((l) => {
                const selected = primary?.id === l.id
                const dust = l.lifecycle_stage === 'dust'
                const mark = coinMarks(card.launches).get(l.id)
                return (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedLaunchId(l.id)}
                      className={cn(
                        'flex w-full flex-wrap items-start justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left text-xs transition-colors',
                        dust
                          ? 'border-red-500/45 bg-red-500/10'
                          : selected
                            ? 'border-brand/45 bg-brand/15'
                            : 'border-white/8 bg-black/25 hover:border-white/20',
                      )}
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          {(() => {
                            const d = launchDisplayName(l)
                            return d.unpaired ? (
                              <>
                                <span className="font-semibold text-foreground">
                                  {d.title}
                                </span>
                                <span className="font-mono text-muted-foreground">
                                  {d.ticker}
                                </span>
                                <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                                  not paired
                                </span>
                              </>
                            ) : (
                              <>
                                <span
                                  className={cn(
                                    'font-semibold',
                                    dust ? 'text-red-400' : 'text-foreground',
                                  )}
                                >
                                  ${d.ticker}
                                </span>
                                <span className="text-muted-foreground">{d.title}</span>
                              </>
                            )
                          })()}
                          {dust ? (
                            <span className="rounded-full bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-400">
                              dust
                            </span>
                          ) : null}
                          {mark?.first ? (
                            <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                              First
                            </span>
                          ) : null}
                          {mark?.topFdv ? (
                            <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-brand uppercase">
                              Top FDV
                            </span>
                          ) : null}
                          {l.pinned ? (
                            <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                              pinned
                            </span>
                          ) : (
                            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                              auto
                            </span>
                          )}
                          {isDemoLaunch(l) ? (
                            <span className="rounded-full bg-risk/15 px-1.5 py-0.5 text-[10px] font-bold text-risk">
                              demo
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                          <ContractLink launch={l} />
                        </div>
                      </div>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          role="button"
                          tabIndex={0}
                          className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase hover:text-risk"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDetach(l.id, false)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.stopPropagation()
                              onDetach(l.id, false)
                            }
                          }}
                        >
                          Remove
                        </span>
                        <span
                          role="button"
                          tabIndex={0}
                          title="Detach and save a Match Lab negative so rematch keeps this mint off"
                          className="text-[10px] font-bold tracking-wide text-brand uppercase hover:text-brand/80"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDetach(l.id, true)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.stopPropagation()
                              onDetach(l.id, true)
                            }
                          }}
                        >
                          Wrong · train
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPinChoices(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onAttachQuery()
                }
              }}
              placeholder="Full Solana CA or 0x… (ticker may be multi-chain)"
              className="min-w-[12rem] flex-1 rounded-full border border-white/10 bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <button
              type="button"
              className="btn-amber"
              disabled={pending || !query.trim()}
              onClick={() => onAttachQuery()}
            >
              Pin coin
            </button>
          </div>

          {pinChoices && pinChoices.length > 0 ? (
            <ul className="mt-2 space-y-1.5">
              {pinChoices.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand/25 bg-brand/10 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-foreground">
                      ${c.symbol}
                    </span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {c.name} · {c.venue}/{c.chain}
                    </span>
                    <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground/80">
                      {c.address}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="rounded-full border border-brand/40 bg-brand/20 px-2.5 py-1 text-[10px] font-bold tracking-wide text-brand uppercase"
                    disabled={pending}
                    onClick={() => onAttachQuery(c.id)}
                  >
                    Pin this
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {hits ? (
            <div className="mt-4 rounded-2xl border border-white/10 bg-black/30 px-3 py-3">
              <p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
                Search results
              </p>
              {hits.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">No scored coins.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {hits.map((h) => (
                    <li
                      key={h.launchId}
                      className={cn(
                        'rounded-xl border px-3 py-2 text-xs',
                        h.linked
                          ? 'border-brand/30 bg-brand/10'
                          : 'border-white/8 bg-black/20',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-foreground">
                            ${h.symbol}
                          </span>
                          <span className="text-muted-foreground">
                            {' '}
                            · {h.name} · {h.venue}
                          </span>
                          <div className="mt-1">
                            <ContractLink
                              launch={{
                                address: h.address,
                                chain: h.chain,
                                venue: h.venue as 'pumpfun' | 'pons',
                              }}
                            />
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            score {h.score}
                            {h.reasons.length
                              ? ` · ${h.reasons.join(' · ')}`
                              : ''}
                          </p>
                        </div>
                        {h.linked ? (
                          <button
                            type="button"
                            className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase hover:text-risk"
                            disabled={pending}
                            onClick={() => onDetach(h.launchId)}
                          >
                            Remove
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="rounded-full border border-brand/35 bg-brand/15 px-2.5 py-1 text-[10px] font-bold tracking-wide text-brand uppercase"
                            disabled={pending}
                            onClick={() => onAttach(h.launchId)}
                          >
                            Pin
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
        ) : null}

        {primary ? (
          <div
            className={cn(
              'mb-4 rounded-2xl border px-4 py-3 text-sm',
              primary.lifecycle_stage === 'dust'
                ? 'border-red-500/45 bg-red-500/10'
                : 'border-white/8 bg-black/30',
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
                Chart focus
              </span>
              {(() => {
                const d = launchDisplayName(primary)
                const dust = primary.lifecycle_stage === 'dust'
                return d.unpaired ? (
                  <>
                    <span className="font-semibold text-foreground">{d.title}</span>
                    <span className="font-mono text-muted-foreground">{d.ticker}</span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-muted-foreground">
                      Not paired yet
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className={cn(
                        'font-semibold',
                        dust ? 'text-red-400' : 'text-foreground',
                      )}
                    >
                      ${d.ticker}
                    </span>
                    <span className="text-muted-foreground">{d.title}</span>
                  </>
                )
              })()}
              {primary.lifecycle_stage === 'dust' ? (
                <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[11px] font-bold text-red-400">
                  Dust
                </span>
              ) : isDemoLaunch(primary) || overlay?.isDemo ? (
                <span className="rounded-full bg-risk/15 px-2 py-0.5 text-[11px] font-bold text-risk">
                  Demo — not a live mint
                </span>
              ) : (
                <span className="rounded-full bg-signal/15 px-2 py-0.5 text-[11px] font-bold text-signal">
                  Live launch
                </span>
              )}
            </div>
            {primary.description ? (
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {primary.description}
              </p>
            ) : null}
            {overlay && !overlay.isDemo && overlay.latestPriceUsd != null ? (
              <p className="mt-2 text-sm">
                <span className="text-muted-foreground">Last price · </span>
                <span className="num font-semibold text-cool">
                  $
                  {overlay.latestPriceUsd < 0.01
                    ? overlay.latestPriceUsd.toExponential(2)
                    : overlay.latestPriceUsd.toFixed(6)}
                </span>
              </p>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="rounded-2xl border border-white/8 bg-black/25 px-4 py-10 text-center text-sm text-muted-foreground">
            Loading price / mention series…
          </div>
        ) : overlay ? (
          <PriceMentionsChart
            overlay={overlay}
            split={Boolean(isAdmin && primary && !isDemoLaunch(primary))}
          />
        ) : (
          <div className="rounded-2xl border border-white/8 bg-black/25 px-4 py-10 text-center text-sm text-muted-foreground">
            Could not load overlay series.
          </div>
        )}

        {overlay ? (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Impressions from engagement snapshots
            {overlay.sources.length ? ` (${overlay.sources.join(', ')})` : ''}.
            Δ1h compares the latest point to ~1 hour earlier.
            {fetchLivePrice
              ? ' Token line is the price. FDV is price × total supply. ATH is the peak FDV we have recorded since tracking started.'
              : ''}
          </p>
        ) : null}

        {message ? (
          <p className="mt-3 text-xs text-muted-foreground">{message}</p>
        ) : null}
      </div>
    </div>
  )
}

function Stat({
  label,
  value,
  hint,
  tip,
}: {
  label: ReactNode
  value: string
  hint: string
  tip: string
}) {
  return (
    <div
      className="rounded-full border border-white/10 bg-black/25 px-3 py-1.5"
      title={tip}
    >
      <span className="text-muted-foreground">{label} </span>
      <span className="num font-bold text-foreground">{value}</span>
      <span className="ml-1 text-[10px] text-muted-foreground">({hint})</span>
    </div>
  )
}
