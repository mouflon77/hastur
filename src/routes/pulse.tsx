import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Bolt, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState, useTransition } from 'react'
import { z } from 'zod'
import { FeedCard } from '#/components/feed/FeedCard'
import { AdminCoinRail } from '#/components/pulse/AdminCoinRail'
import { NarrativeDetail } from '#/components/pulse/NarrativeDetail'
import { AppShell } from '#/components/shell/AppShell'
import { getAdminSessionFn } from '#/server/auth'
import {
  attachNarrativeLaunchFn,
  getCoinsFn,
  getPulseFn,
} from '#/server/pulse'
import { refreshIndexFn, tickMentionsFn } from '#/server/refresh'
import { tickChainPassFn } from '#/server/lifecycle'
import type { CoinRow, NarrativeCard } from '#/data/types'
import type {
  PulsePage,
  PulseSourceCounts,
  PulseView,
  PulseViewCounts,
} from '#/data/queries/pulse'
import { cn } from '#/lib/cn'

type SourceFilter = 'all' | 'news' | 'x' | 'youtube'

const PAGE_SIZE = 50
const MENTION_TICK_MS = 5 * 60_000
const CHAIN_TICK_MS = 15 * 60_000

const pulseSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  source: z.enum(['all', 'news', 'x', 'youtube']).default('all').catch('all'),
  view: z
    .enum(['latest', 'highest', 'archived'])
    .default('latest')
    .catch('latest'),
})

export const Route = createFileRoute('/pulse')({
  validateSearch: pulseSearchSchema,
  // Keep SSR off — hydrating 50 cards + D1 on the Worker often trips Error 1102.
  ssr: false,
  loaderDeps: ({ search }) => ({
    page: search.page,
    source: search.source,
    view: search.view,
  }),
  loader: async ({ deps }) => {
    const board = await getPulseFn({
      data: {
        page: deps.page,
        pageSize: PAGE_SIZE,
        source: deps.source,
        view: deps.view,
      },
    })
    const session = await getAdminSessionFn()
    let coins: CoinRow[] = []
    if (session) {
      try {
        coins = await getCoinsFn()
      } catch {
        coins = []
      }
    }
    return { board, coins, isAdmin: Boolean(session) }
  },
  head: () => ({
    meta: [
      { title: 'Pulse · hastur' },
      {
        name: 'description',
        content: 'Live lore — Attention, Gap, Velocity.',
      },
    ],
  }),
  component: PulsePageView,
})

function PulsePageView() {
  const data = Route.useLoaderData()
  const { page, source, view } = Route.useSearch()
  const navigate = useNavigate({ from: '/pulse' })
  const [board, setBoard] = useState<PulsePage>(data.board)
  const [coins, setCoins] = useState<CoinRow[]>(data.coins)
  const [isAdmin] = useState(data.isAdmin)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [matchMsg, setMatchMsg] = useState<string | null>(null)
  const refresh = useServerFn(refreshIndexFn)
  const tickMentions = useServerFn(tickMentionsFn)
  const tickChain = useServerFn(tickChainPassFn)
  const reloadPulse = useServerFn(getPulseFn)
  const reloadCoins = useServerFn(getCoinsFn)
  const attachLaunch = useServerFn(attachNarrativeLaunchFn)
  const [pending, start] = useTransition()

  useEffect(() => {
    setBoard(data.board)
    setCoins(data.coins)
  }, [data.board, data.coins])

  const narratives = board.narratives
  const counts: PulseSourceCounts = board.counts
  const viewCounts: PulseViewCounts = board.viewCounts
  const totalPages = Math.max(1, Math.ceil(board.total / board.pageSize))
  const canPrev = page > 1
  const canNext = page < totalPages

  async function reloadAll(opts?: {
    page?: number
    source?: SourceFilter
    view?: PulseView
  }) {
    const next = await reloadPulse({
      data: {
        page: opts?.page ?? page,
        pageSize: PAGE_SIZE,
        source: opts?.source ?? source,
        view: opts?.view ?? view,
      },
    })
    setBoard(next)
    if (isAdmin) {
      try {
        setCoins(await reloadCoins())
      } catch {
        /* not signed in */
      }
    }
  }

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
    if (!isAdmin) return
    const mentionId = window.setInterval(() => {
      start(async () => {
        try {
          await tickMentions()
          await reloadAll()
        } catch (e) {
          console.error('[pulse] mention tick failed', e)
        }
      })
    }, MENTION_TICK_MS)
    const chainId = window.setInterval(() => {
      start(async () => {
        try {
          await tickChain()
          await reloadAll()
        } catch (e) {
          console.error('[pulse] chain tick failed', e)
        }
      })
    }, CHAIN_TICK_MS)
    return () => {
      window.clearInterval(mentionId)
      window.clearInterval(chainId)
    }
  }, [isAdmin, tickMentions, tickChain, page, source, view])

  function setView(next: PulseView) {
    navigate({
      search: (prev) => ({ ...prev, view: next, page: 1 }),
    })
  }

  function setSource(next: SourceFilter) {
    navigate({
      search: (prev) => ({ ...prev, source: next, page: 1 }),
    })
  }

  function setPage(next: number) {
    navigate({
      search: (prev) => ({ ...prev, page: next }),
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function onRefresh() {
    if (!isAdmin) return
    start(async () => {
      try {
        await refresh()
        await reloadAll()
      } catch (e) {
        console.error('[pulse] refresh failed', e)
      }
    })
  }

  function onDropLaunch(narrativeId: string, launchId: string) {
    setMatchMsg(null)
    start(async () => {
      try {
        const next = await attachLaunch({
          data: { narrativeId, launchId },
        })
        setBoard((prev) => ({
          ...prev,
          narratives: prev.narratives.map((n) =>
            n.id === next.id ? next : n,
          ),
        }))
        setCoins(await reloadCoins())
        setMatchMsg('Matched')
      } catch (e) {
        setMatchMsg(e instanceof Error ? e.message : String(e))
      }
    })
  }

  const from = board.total === 0 ? 0 : (page - 1) * board.pageSize + 1
  const to = Math.min(page * board.pageSize, board.total)

  return (
    <AppShell
      onRefresh={isAdmin ? onRefresh : undefined}
      refreshing={pending}
    >
      <main className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-14">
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
          Early lore worth following — Attention, Gap, Velocity.
        </p>

        <div className="mt-8 mb-6 flex flex-wrap items-center gap-3">
          {isAdmin ? (
            <button
              type="button"
              className="btn-amber"
              onClick={onRefresh}
              disabled={pending}
            >
              {pending ? 'Syncing…' : 'Refresh'}
            </button>
          ) : null}
          <p className="rounded-full border border-white/10 bg-[#0d0e13]/80 px-4 py-2.5 text-xs text-muted-foreground backdrop-blur-md">
            {board.total === 0
              ? '0 stories'
              : `${from}–${to} of ${board.total} stories`}
            {isAdmin ? ` · ${coins.length} launches` : ''}
          </p>
          {matchMsg ? (
            <p className="text-xs text-muted-foreground">{matchMsg}</p>
          ) : null}
        </div>

        {isAdmin ? (
          <AdminCoinRail coins={coins} onCoinsChange={setCoins} />
        ) : null}

        <div className="mb-3 flex flex-wrap gap-2">
          {(
            [
              {
                id: 'latest' as const,
                label: 'Latest',
                hint: 'Viral · last 24h',
                count: viewCounts.latest,
                active: 'border-brand/40 bg-brand/15 text-brand',
              },
              {
                id: 'highest' as const,
                label: 'Highest',
                hint: 'Attention · no live price API',
                count: viewCounts.highest,
                active: 'border-cool/40 bg-cool/15 text-cool',
              },
              {
                id: 'archived' as const,
                label: 'Archived',
                hint: 'Older than 24h',
                count: viewCounts.archived,
                active: 'border-white/25 bg-white/10 text-foreground',
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.hint}
              onClick={() => setView(t.id)}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors',
                view === t.id
                  ? t.active
                  : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
              )}
            >
              {t.label}
              <span className="ml-1.5 opacity-70">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {(
            [
              {
                id: 'all' as const,
                label: 'All',
                count: counts.all,
                active: 'border-brand/40 bg-brand/15 text-brand',
              },
              {
                id: 'news' as const,
                label: 'News',
                count: counts.news,
                active: 'border-cool/40 bg-cool/15 text-cool',
              },
              {
                id: 'x' as const,
                label: 'X',
                count: counts.x,
                active: 'border-cool/40 bg-cool/15 text-cool',
              },
              {
                id: 'youtube' as const,
                label: 'YouTube',
                count: counts.youtube,
                active: 'border-cool/40 bg-cool/15 text-cool',
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSource(t.id)}
              className={cn(
                'rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide transition-colors',
                source === t.id
                  ? t.active
                  : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
              )}
            >
              {t.label}
              <span className="ml-1.5 opacity-70">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          {narratives.length === 0 ? (
            <div className="panel p-6 text-sm text-muted-foreground">
              {board.total === 0
                ? view === 'archived'
                  ? 'No archived lore yet — stories older than 24h land here.'
                  : view === 'highest'
                    ? 'No active lore in the last 24h to rank by attention.'
                    : source === 'all'
                      ? 'No lore yet. Refresh to pull Google News, YouTube, and X (when keys are set).'
                      : source === 'news'
                        ? 'No live News stories. Refresh to pull Google News RSS.'
                        : source === 'x'
                          ? 'No live X stories. Set X_BEARER_TOKEN (Basic+ with Recent Search) and Refresh.'
                          : 'No live YouTube stories. Set YOUTUBE_API_KEY and Refresh.'
                : 'No stories on this page.'}
            </div>
          ) : (
            narratives.map((n) => (
              <FeedCard
                key={n.id}
                narrative={n}
                onOpen={() => setSelectedId(n.id)}
                onDropLaunch={
                  isAdmin
                    ? (launchId) => onDropLaunch(n.id, launchId)
                    : undefined
                }
              />
            ))
          )}
        </div>

        {board.total > board.pageSize ? (
          <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-5">
            <p className="text-xs text-muted-foreground">
              Page {page} of {totalPages} · {PAGE_SIZE} per page
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canPrev || pending}
                onClick={() => setPage(page - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-white/20 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={!canNext || pending}
                onClick={() => setPage(page + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-white/20 disabled:opacity-40"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </main>

      {selected ? (
        <NarrativeDetail
          narrative={selected}
          isAdmin={isAdmin}
          view={view}
          onClose={() => setSelectedId(null)}
          onNarrativeChange={(next: NarrativeCard) => {
            setBoard((prev) => ({
              ...prev,
              narratives: prev.narratives.map((n) =>
                n.id === next.id ? next : n,
              ),
            }))
            if (isAdmin) {
              start(async () => {
                try {
                  setCoins(await reloadCoins())
                } catch {
                  /* ignore */
                }
              })
            }
          }}
        />
      ) : null}
    </AppShell>
  )
}
