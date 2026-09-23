import { createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Bolt } from 'lucide-react'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { FeedCard } from '#/components/feed/FeedCard'
import { CoinCard } from '#/components/pulse/CoinCard'
import { NarrativeDetail } from '#/components/pulse/NarrativeDetail'
import { AppShell } from '#/components/shell/AppShell'
import { getCoinsFn, getPulseFn } from '#/server/pulse'
import { refreshIndexFn, tickMentionsFn } from '#/server/refresh'
import { tickChainPassFn } from '#/server/lifecycle'
import type { CoinRow, NarrativeCard } from '#/data/types'
import { cn } from '#/lib/cn'

type MainTab = 'lore' | 'coins'
type SourceFilter = 'all' | 'tiktok' | 'news'

const MENTION_TICK_MS = 5 * 60_000
const CHAIN_TICK_MS = 15 * 60_000

function narrativeHasLiveSource(
  n: NarrativeCard,
  source: Exclude<SourceFilter, 'all'>,
): boolean {
  const meta = n.source_meta?.length
    ? n.source_meta
    : n.sources.map((s) => ({ source: s, live: false }))
  return meta.some((m) => m.source === source && m.live)
}

export const Route = createFileRoute('/pulse')({
  loader: async () => {
    let narratives = await getPulseFn()
    if (narratives.length === 0) {
      await refreshIndexFn()
      narratives = await getPulseFn()
    }
    const coins = await getCoinsFn()
    return { narratives, coins }
  },
  head: () => ({
    meta: [
      { title: 'Pulse · hastur' },
      {
        name: 'description',
        content:
          'Live lore and matched coins — Attention, Gap, Velocity.',
      },
    ],
  }),
  component: PulsePage,
})

function PulsePage() {
  const data = Route.useLoaderData()
  const [narratives, setNarratives] = useState<NarrativeCard[]>(data.narratives)
  const [coins, setCoins] = useState<CoinRow[]>(data.coins)
  const [mainTab, setMainTab] = useState<MainTab>('lore')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const refresh = useServerFn(refreshIndexFn)
  const tickMentions = useServerFn(tickMentionsFn)
  const tickChain = useServerFn(tickChainPassFn)
  const reloadPulse = useServerFn(getPulseFn)
  const reloadCoins = useServerFn(getCoinsFn)
  const [pending, start] = useTransition()

  async function reloadAll() {
    const [n, c] = await Promise.all([reloadPulse(), reloadCoins()])
    setNarratives(n)
    setCoins(c)
  }

  const filtered = useMemo(() => {
    if (sourceFilter === 'all') return narratives
    return narratives.filter((n) => narrativeHasLiveSource(n, sourceFilter))
  }, [narratives, sourceFilter])

  const tiktokCount = useMemo(
    () => narratives.filter((n) => narrativeHasLiveSource(n, 'tiktok')).length,
    [narratives],
  )

  const newsCount = useMemo(
    () => narratives.filter((n) => narrativeHasLiveSource(n, 'news')).length,
    [narratives],
  )

  const matchedCoins = useMemo(
    () => coins.filter((c) => c.narratives.length > 0).length,
    [coins],
  )

  const selected = narratives.find((n) => n.id === selectedId) ?? null

  useEffect(() => {
    if (!selectedId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId])

  useEffect(() => {
    const mentionId = window.setInterval(() => {
      start(async () => {
        await tickMentions()
        await reloadAll()
      })
    }, MENTION_TICK_MS)
    const chainId = window.setInterval(() => {
      start(async () => {
        await tickChain()
        await reloadAll()
      })
    }, CHAIN_TICK_MS)
    return () => {
      window.clearInterval(mentionId)
      window.clearInterval(chainId)
    }
  }, [tickMentions, tickChain, reloadPulse, reloadCoins])

  function onRefresh() {
    start(async () => {
      await refresh()
      await tickChain()
      await reloadAll()
    })
  }

  return (
    <AppShell onRefresh={onRefresh} refreshing={pending}>
      <main className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-surface/70 px-3.5 py-1.5 text-[11px] font-bold tracking-widest text-brand uppercase shadow-[0_4px_20px_rgba(0,0,0,0.4)] backdrop-blur-xl">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-75" />
            <span className="live-dot relative" />
          </span>
          <Bolt className="h-3.5 w-3.5" />
          Live · Attention · Gap · Velocity
        </div>

        <h1 className="max-w-4xl text-4xl leading-[1.08] font-bold tracking-tight text-foreground md:text-6xl">
          Pulse
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
          Early lore and real launches. Coins rematch to narratives every 15 minutes.
        </p>

        <div className="mt-8 mb-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn-amber" onClick={onRefresh} disabled={pending}>
            {pending ? 'Syncing…' : 'Refresh'}
          </button>
          <p className="rounded-full border border-white/10 bg-[#0d0e13]/80 px-4 py-2.5 text-xs text-muted-foreground backdrop-blur-md">
            {mainTab === 'lore'
              ? `${filtered.length} stories`
              : `${coins.length} coins · ${matchedCoins} matched`}
          </p>
        </div>

        {/* Main: Lore | Coins */}
        <div className="mb-4 flex flex-wrap gap-2 border-b border-white/8 pb-4">
          {(
            [
              { id: 'lore' as const, label: 'Lore', count: narratives.length },
              { id: 'coins' as const, label: 'Coins', count: coins.length },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setMainTab(t.id)
                setSelectedId(null)
              }}
              className={cn(
                'rounded-full border px-4 py-2 text-sm font-bold tracking-wide transition-colors',
                mainTab === t.id
                  ? 'border-brand/40 bg-brand/15 text-brand'
                  : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
              )}
            >
              {t.label}
              <span className="ml-1.5 opacity-70">{t.count}</span>
            </button>
          ))}
        </div>

        {mainTab === 'lore' ? (
          <>
            <div className="mb-6 flex flex-wrap gap-2">
              {(
                [
                  {
                    id: 'all' as const,
                    label: 'All',
                    count: narratives.length,
                    active:
                      'border-brand/40 bg-brand/15 text-brand',
                  },
                  {
                    id: 'tiktok' as const,
                    label: 'TikTok',
                    count: tiktokCount,
                    active:
                      'border-signal/40 bg-signal/15 text-signal',
                  },
                  {
                    id: 'news' as const,
                    label: 'News',
                    count: newsCount,
                    active:
                      'border-cool/40 bg-cool/15 text-cool',
                  },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSourceFilter(t.id)}
                  className={cn(
                    'rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors',
                    sourceFilter === t.id
                      ? t.active
                      : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
                  )}
                >
                  {t.label}
                  <span className="ml-1.5 opacity-70">{t.count}</span>
                </button>
              ))}
              <span
                className="rounded-full border border-dashed border-white/15 bg-black/20 px-3.5 py-1.5 text-xs font-bold tracking-wide text-muted-foreground/70"
                title="X ingest coming soon"
              >
                X · Coming soon
              </span>
            </div>

            {filtered.length === 0 ? (
              <div className="panel p-8 text-sm text-muted-foreground">
                {narratives.length === 0
                  ? 'No lore yet. Refresh to pull TikTok and Google News.'
                  : sourceFilter === 'tiktok'
                    ? 'No live TikTok stories in this batch.'
                    : sourceFilter === 'news'
                      ? 'No live News stories in this batch. Refresh to pull Google News RSS.'
                      : 'No stories match this filter.'}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {filtered.map((n) => (
                  <FeedCard
                    key={n.id}
                    narrative={n}
                    onOpen={() => setSelectedId(n.id)}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            {coins.length === 0 ? (
              <div className="panel space-y-2 p-8 text-sm text-muted-foreground">
                <p className="font-semibold text-foreground">No live coins indexed yet</p>
        <p>
          Live coins come from DexScreener (pump.fun + Robinhood). Hit Refresh if
          this is empty — Alchemy alone misses Creates buried under Buy/Sell spam.
        </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {coins.map((c) => (
                  <CoinCard
                    key={c.id}
                    coin={c}
                    onOpenNarrative={(id) => {
                      setMainTab('lore')
                      setSelectedId(id)
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {selected ? (
        <NarrativeDetail
          narrative={selected}
          onClose={() => setSelectedId(null)}
          onNarrativeChange={(next) => {
            setNarratives((prev) =>
              prev.map((n) => (n.id === next.id ? next : n)),
            )
            start(async () => {
              setCoins(await reloadCoins())
            })
          }}
        />
      ) : null}
    </AppShell>
  )
}
