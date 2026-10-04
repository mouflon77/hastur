import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Bolt, ChevronLeft, ChevronRight, Columns3 } from 'lucide-react'
import { useEffect, useState, useTransition } from 'react'
import { z } from 'zod'
import { FeedCard } from '#/components/feed/FeedCard'
import { AdminCoinRail } from '#/components/pulse/AdminCoinRail'
import { NarrativeBoard } from '#/components/pulse/NarrativeBoard'
import { NarrativeDetail } from '#/components/pulse/NarrativeDetail'
import { AppShell } from '#/components/shell/AppShell'
import { getAdminSessionFn } from '#/server/auth'
import {
  attachNarrativeLaunchFn,
  getCoinsFn,
  getPulseFn,
  getWatchedFn,
} from '#/server/pulse'
import { COOKIE_CHOICE_EVENT } from '#/components/shell/CookieNotice'
import {
  readCookieChoice,
  readWatchIds,
  toggleWatchId,
  writeWatchIds,
  type CookieChoice,
} from '#/lib/watchlist'
import { refreshIndexFn } from '#/server/refresh'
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
const BOARD_RELOAD_MS = 90_000
const LAYOUT_KEY = 'hastur-pulse-layout'

function mergeNarratives(...groups: NarrativeCard[][]): NarrativeCard[] {
  const byId = new Map<string, NarrativeCard>()
  for (const group of groups) {
    for (const narrative of group) byId.set(narrative.id, narrative)
  }
  return [...byId.values()]
}

const EMPTY_COUNTS: PulseSourceCounts = { all: 0, news: 0, x: 0, youtube: 0 }
const EMPTY_VIEWS: PulseViewCounts = {
  latest: 0,
  updated: 0,
  highest: 0,
  archived: 0,
}

const pulseSearchSchema = z.object({
  page: z.number().int().min(1).default(1).catch(1),
  source: z.enum(['all', 'news', 'x', 'youtube']).default('all').catch('all'),
  view: z
    .enum(['latest', 'updated', 'highest', 'archived', 'watching'])
    .default('latest')
    .catch('latest'),
})

export const Route = createFileRoute('/pulse')({
  validateSearch: pulseSearchSchema,
  // Document request stays a shell. The board loads after paint so a
  // full refresh cannot trip Cloudflare Error 1102 while rendering HTML.
  ssr: false,
  loader: async () => {
    try {
      const session = await getAdminSessionFn()
      const role = session?.role ?? null
      return {
        role,
        isAdmin: role === 'super' || role === 'admin',
        signedIn: role != null,
      }
    } catch {
      return { role: null, isAdmin: false, signedIn: false }
    }
  },
  head: () => ({
    meta: [
      { title: 'Pulse · hastur' },
      {
        name: 'description',
        content: 'Live lore — Signal, Fringe, Velocity, and R0.',
      },
    ],
  }),
  component: PulsePageView,
})

function emptyBoard(view: PulseView): PulsePage {
  return {
    narratives: [],
    total: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    counts: EMPTY_COUNTS,
    viewCounts: EMPTY_VIEWS,
    view,
  }
}

function PulsePageView() {
  const data = Route.useLoaderData()
  const { page, source, view } = Route.useSearch()
  const navigate = useNavigate({ from: '/pulse' })
  const [board, setBoard] = useState<PulsePage>(() => emptyBoard(view))
  const [coins, setCoins] = useState<CoinRow[]>([])
  const [isAdmin] = useState(data.isAdmin)
  const [signedIn] = useState(data.signedIn)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  /** Keeps the open story on screen after it leaves the Watching shelf. */
  const [opened, setOpened] = useState<NarrativeCard | null>(null)
  const [matchMsg, setMatchMsg] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadingBoard, setLoadingBoard] = useState(true)
  const [watchIds, setWatchIds] = useState<string[]>([])
  const [cookieChoice, setCookieChoice] = useState<CookieChoice>('unknown')
  const refresh = useServerFn(refreshIndexFn)
  const reloadPulse = useServerFn(getPulseFn)
  const loadWatched = useServerFn(getWatchedFn)
  const reloadCoins = useServerFn(getCoinsFn)
  const attachLaunch = useServerFn(attachNarrativeLaunchFn)
  const [pending, start] = useTransition()
  const [layout, setLayout] = useState<'feed' | 'board'>(() => {
    if (!data.signedIn || typeof localStorage === 'undefined') return 'feed'
    return localStorage.getItem(LAYOUT_KEY) === 'board' ? 'board' : 'feed'
  })
  const [laneNarratives, setLaneNarratives] = useState<NarrativeCard[]>([])
  const [lanesLoading, setLanesLoading] = useState(false)

  async function reloadAll(opts?: {
    page?: number
    source?: SourceFilter
    view?: PulseView
  }) {
    const nextView = opts?.view ?? view
    if (nextView === 'watching') {
      const narratives = watchIds.length
        ? await loadWatched({ data: { ids: watchIds } })
        : []
      setBoard((prev) => ({
        ...prev,
        narratives,
        total: narratives.length,
        page: 1,
        pageSize: PAGE_SIZE,
        view: 'watching',
      }))
      setLoadError(null)
      return
    }
    const next = await reloadPulse({
      data: {
        page: opts?.page ?? page,
        pageSize: PAGE_SIZE,
        source: opts?.source ?? source,
        view: nextView,
      },
    })
    setBoard(next)
    setLoadError(null)
    if (signedIn) {
      try {
        setCoins(await reloadCoins())
      } catch {
        /* coins are optional; the board still stands */
      }
    }
    return next
  }

  async function reloadLanes(nextSource?: SourceFilter) {
    const src = nextSource ?? source
    if (view === 'watching') return
    const [latest, updated] = await Promise.all([
      reloadPulse({
        data: { page: 1, pageSize: PAGE_SIZE, source: src, view: 'latest' },
      }),
      reloadPulse({
        data: { page: 1, pageSize: PAGE_SIZE, source: src, view: 'updated' },
      }),
    ])
    setLaneNarratives(mergeNarratives(latest.narratives, updated.narratives))
  }

  const narratives = board.narratives
  const counts: PulseSourceCounts = board.counts
  const viewCounts: PulseViewCounts = board.viewCounts
  const totalPages = Math.max(1, Math.ceil(board.total / board.pageSize))
  const canPrev = page > 1
  const canNext = page < totalPages

  const selected =
    narratives.find((n) => n.id === selectedId) ??
    (opened?.id === selectedId ? opened : null)

  useEffect(() => {
    let cancelled = false
    setLoadingBoard(true)
    setLoadError(null)
    reloadAll()
      .catch((e) => {
        if (cancelled) return
        console.error('[pulse] board load failed', e)
        setLoadError('Pulse is busy on Cloudflare. Wait a moment and try again.')
      })
      .finally(() => {
        if (!cancelled) setLoadingBoard(false)
      })
    return () => {
      cancelled = true
    }
    // reloadAll closes over the current search params and watch list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, source, view, view === 'watching' ? watchIds.join(',') : ''])

  useEffect(() => {
    const choice = readCookieChoice()
    setCookieChoice(choice)
    if (choice === 'yes') setWatchIds(readWatchIds())
    const onChoice = () => {
      const next = readCookieChoice()
      setCookieChoice(next)
      if (next === 'yes') {
        setWatchIds((ids) => {
          writeWatchIds(ids)
          return ids
        })
      }
      if (next === 'no') setWatchIds([])
    }
    window.addEventListener(COOKIE_CHOICE_EVENT, onChoice)
    return () => window.removeEventListener(COOKIE_CHOICE_EVENT, onChoice)
  }, [])

  function toggleWatch(id: string) {
    setWatchIds((prev) => {
      const next = toggleWatchId(prev, id)
      if (cookieChoice === 'yes' || readCookieChoice() === 'yes') {
        writeWatchIds(next)
      }
      return next
    })
  }

  useEffect(() => {
    if (!signedIn || layout !== 'board' || view === 'watching') return
    let cancelled = false
    setLanesLoading(true)
    reloadLanes()
      .catch((e) => {
        if (cancelled) return
        console.error('[pulse] dashboard load failed', e)
        setLoadError('Pulse is busy on Cloudflare. Wait a moment and try again.')
      })
      .finally(() => {
        if (!cancelled) setLanesLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, layout, source, view])

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return
      reloadAll().catch(() => {
        /* cron keeps ingesting; the next reload can pick it up */
      })
      if (signedIn && layout === 'board' && view !== 'watching') {
        reloadLanes().catch(() => {
          /* next tick */
        })
      }
    }, BOARD_RELOAD_MS)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, source, view, signedIn, layout])

  useEffect(() => {
    if (!selectedId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId])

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
        if (layout === 'board') await reloadLanes()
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
        setLaneNarratives((prev) =>
          prev.map((n) => (n.id === next.id ? next : n)),
        )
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
      <main
        className={cn(
          'mx-auto px-4 pb-10 md:px-6 md:pb-14',
          signedIn ? 'pt-0' : 'pt-10 md:pt-14',
          layout === 'board' && signedIn ? 'max-w-[1440px]' : 'max-w-3xl',
        )}
      >
        {signedIn ? (
          <AdminCoinRail
            coins={coins}
            onCoinsChange={setCoins}
            readOnly={!isAdmin}
          />
        ) : null}
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-surface/70 px-3.5 py-1.5 text-[11px] font-bold tracking-widest text-brand uppercase shadow-[0_4px_20px_rgba(0,0,0,0.4)] backdrop-blur-xl">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-75" />
            <span className="live-dot relative" />
          </span>
          <Bolt className="h-3.5 w-3.5" />
          Live · Signal · Fringe · Velocity
        </div>

        <h1 className="max-w-4xl text-4xl leading-[1.08] font-bold tracking-tight text-foreground md:text-6xl">
          Pulse
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
          Early lore worth following — Signal, Fringe, Velocity, and R0.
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
            {signedIn && layout === 'board'
              ? `${(view === 'watching' ? narratives : laneNarratives).length} stories`
              : board.total === 0
                ? '0 stories'
                : `${from}–${to} of ${board.total} stories`}
            {signedIn ? ` · ${coins.length} launches` : ''}
          </p>
          {matchMsg ? (
            <p className="text-xs text-muted-foreground">{matchMsg}</p>
          ) : null}
          {signedIn ? (
            <button
              type="button"
              aria-pressed={layout === 'board'}
              aria-label="Multi-column narrative dashboard"
              title="Multi-column narrative dashboard"
              onClick={() => {
                const next = layout === 'board' ? 'feed' : 'board'
                setLayout(next)
                localStorage.setItem(LAYOUT_KEY, next)
              }}
              className={cn(
                'ml-auto inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors',
                layout === 'board'
                  ? 'border-brand/40 bg-brand/15 text-brand'
                  : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
              )}
            >
              <Columns3 className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {layout === 'feed' || !signedIn ? (
        <div className="mb-3 flex flex-wrap gap-2">
          {(
            [
              {
                id: 'latest' as const,
                label: 'Latest',
                hint: 'New stories in the last 24h',
                count: viewCounts.latest,
                active: 'border-brand/40 bg-brand/15 text-brand',
              },
              {
                id: 'updated' as const,
                label: 'Updated',
                hint: 'Older stories refreshed in the last 24h',
                count: viewCounts.updated,
                active: 'border-signal/40 bg-signal/15 text-signal',
              },
              {
                id: 'highest' as const,
                label: 'Highest',
                hint: 'Highest R0 among stories first seen in 24h',
                count: viewCounts.highest,
                active: 'border-cool/40 bg-cool/15 text-cool',
              },
              {
                id: 'archived' as const,
                label: 'Archived',
                hint: 'Not new and not updated in 24h',
                count: viewCounts.archived,
                active: 'border-white/25 bg-white/10 text-foreground',
              },
              {
                id: 'watching' as const,
                label: 'Watching',
                hint: 'Stories you heart. Saved in a cookie on this browser.',
                count: watchIds.length,
                active: 'border-[#c45368]/50 bg-[#c45368]/15 text-[#f6b7b4]',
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
        ) : null}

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

        {loadError ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-muted-foreground">
            <p>{loadError}</p>
            <button
              type="button"
              className="btn-amber"
              onClick={() => {
                setLoadingBoard(true)
                setLoadError(null)
                reloadAll()
                  .catch(() =>
                    setLoadError(
                      'Pulse is busy on Cloudflare. Wait a moment and try again.',
                    ),
                  )
                  .finally(() => setLoadingBoard(false))
              }}
            >
              Try again
            </button>
          </div>
        ) : null}

        {signedIn && layout === 'board' ? (
          <NarrativeBoard
            narratives={view === 'watching' ? narratives : laneNarratives}
            loading={lanesLoading || (view === 'watching' && loadingBoard)}
            onOpen={(n) => {
              setSelectedId(n.id)
              setOpened(n)
            }}
            onDropLaunch={
              isAdmin
                ? (narrativeId, launchId) => onDropLaunch(narrativeId, launchId)
                : undefined
            }
          />
        ) : (
        <>
        <div className="flex flex-col gap-3">
          {loadingBoard && narratives.length === 0 ? (
            <div className="panel p-6 text-sm text-muted-foreground">
              Loading stories…
            </div>
          ) : narratives.length === 0 ? (
            <div className="panel p-6 text-sm text-muted-foreground">
              {board.total === 0
                ? view === 'watching'
                  ? 'No stories on your watch list yet. Heart one to keep it here.'
                  : view === 'archived'
                  ? 'No archived lore — stories that are neither new nor updated in 24h land here.'
                  : view === 'updated'
                    ? 'No older stories refreshed in the last 24h.'
                    : view === 'highest'
                      ? 'No stories first seen in the last 24h to rank by R0.'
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
                watched={watchIds.includes(n.id)}
                onToggleWatch={() => toggleWatch(n.id)}
                onOpen={() => {
                  setSelectedId(n.id)
                  setOpened(n)
                }}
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
        </>
        )}
      </main>

      {selected ? (
        <NarrativeDetail
          narrative={selected}
          isAdmin={isAdmin}
          view={view}
          watched={watchIds.includes(selected.id)}
          onToggleWatch={() => toggleWatch(selected.id)}
          onClose={() => setSelectedId(null)}
          onNarrativeChange={(next: NarrativeCard) => {
            setOpened(next)
            setBoard((prev) => ({
              ...prev,
              narratives: prev.narratives.map((n) =>
                n.id === next.id ? next : n,
              ),
            }))
            setLaneNarratives((prev) =>
              prev.map((n) => (n.id === next.id ? next : n)),
            )
            if (signedIn) {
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
