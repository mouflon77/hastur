import { ChevronLeft, ChevronRight, GripVertical, Plus, X } from 'lucide-react'
import { useServerFn } from '@tanstack/react-start'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from 'react'
import { CopyAddressButton } from '#/components/pulse/ContractLink'
import { VenueLogo } from '#/components/pulse/VenueLogo'
import { getLaunchExplorer } from '#/modules/chain/explorer'
import { launchDisplayName } from '#/modules/chain/enrich'
import { ageLabel } from '#/modules/ingest/trends'
import { addLaunchByCaFn, deleteLaunchFn } from '#/server/pulse'
import type { CoinRow } from '#/data/types'
import { cn } from '#/lib/cn'

export const HASTUR_LAUNCH_DND = 'application/x-hastur-launch'

function CoinChip({
  coin,
  onRemoved,
  readOnly = false,
  fresh = false,
}: {
  coin: CoinRow
  onRemoved: (id: string) => void
  readOnly?: boolean
  /** Arrived in the latest fetch. Clears on the next fetch. */
  fresh?: boolean
}) {
  const remove = useServerFn(deleteLaunchFn)
  const [pending, start] = useTransition()
  const display = launchDisplayName(coin)
  const ticker = display.unpaired ? 'NEW' : display.ticker
  const explorer = getLaunchExplorer(coin)
  const matched = coin.narratives.length > 0
  const dust = coin.lifecycle_stage === 'dust'

  return (
    <div
      draggable={!pending && !readOnly}
      onDragStart={(e) => {
        e.dataTransfer.setData(HASTUR_LAUNCH_DND, coin.id)
        e.dataTransfer.effectAllowed = 'link'
      }}
      data-coin-id={coin.id}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border py-1 pr-1 pl-1.5 text-[11px]',
        dust
          ? 'border-red-500/50 bg-red-500/15'
          : 'border-white/10 bg-black/40',
        fresh && 'coin-arrive',
        pending && 'opacity-50',
      )}
    >
      {readOnly ? null : (
        <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground/50 active:cursor-grabbing" />
      )}
      <VenueLogo venue={coin.venue} size={16} />
      {explorer ? (
        <a
          href={explorer.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(
            'font-mono font-bold hover:underline',
            dust ? 'text-red-400' : 'text-brand',
          )}
          title={`Open on FOMO · ${coin.address}`}
          onClick={(e) => e.stopPropagation()}
        >
          ${ticker}
        </a>
      ) : (
        <span
          className={cn(
            'font-mono font-bold',
            dust ? 'text-red-400' : 'text-brand',
          )}
        >
          ${ticker}
        </span>
      )}
      {fresh ? (
        <span className="rounded-full bg-signal/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-signal uppercase">
          new
        </span>
      ) : null}
      <span className="whitespace-nowrap text-muted-foreground">
        {ageLabel(coin.launched_at)}
      </span>
      {coin.description ? (
        <span
          className="max-w-[16rem] truncate text-foreground/75"
          title={coin.description}
        >
          {coin.description}
        </span>
      ) : null}
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide',
          dust
            ? 'bg-red-500/20 text-red-400'
            : matched
              ? 'bg-brand/15 text-brand'
              : 'bg-white/5 text-muted-foreground',
        )}
      >
        {dust ? 'dust' : matched ? 'matched' : 'open'}
      </span>
      <CopyAddressButton address={coin.address} />
      {readOnly ? null : (
      <button
        type="button"
        aria-label={`Remove $${ticker}`}
        disabled={pending}
        className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
        onClick={() => {
          start(async () => {
            try {
              await remove({ data: { launchId: coin.id } })
              onRemoved(coin.id)
            } catch (e) {
              console.error('[coins] remove failed', e)
            }
          })
        }}
      >
        <X className="h-3.5 w-3.5" />
      </button>
      )}
    </div>
  )
}

/**
 * Admin coin strip — fixed under the nav so it stays on top while
 * scrolling narratives for drag-and-drop matching.
 */
export function AdminCoinRail({
  coins,
  onCoinsChange,
  readOnly = false,
}: {
  coins: CoinRow[]
  onCoinsChange: (next: CoinRow[]) => void
  /** Members can see tokens. They cannot add, remove, or drag them. */
  readOnly?: boolean
}) {
  const addCa = useServerFn(addLaunchByCaFn)
  const [ca, setCa] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const scrollerRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const prevKey = useRef<string | null>(null)
  const positions = useRef(new Map<string, number>())
  const [barH, setBarH] = useState(112)
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set())
  const coinKey = coins.map((c) => c.id).join('\0')
  const ordered = useMemo(() => {
    const byNewest = [...coins].sort((a, b) => {
      const dt = Date.parse(b.launched_at) - Date.parse(a.launched_at)
      if (dt !== 0) return dt
      return a.id < b.id ? 1 : -1
    })
    if (freshIds.size === 0) return byNewest
    return [
      ...byNewest.filter((c) => freshIds.has(c.id)),
      ...byNewest.filter((c) => !freshIds.has(c.id)),
    ]
  }, [coins, freshIds])
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)

  function syncScroll() {
    const el = scrollerRef.current
    if (!el) {
      setCanLeft(false)
      setCanRight(false)
      return
    }
    const max = el.scrollWidth - el.clientWidth
    setCanLeft(el.scrollLeft > 2)
    setCanRight(max > 2 && el.scrollLeft < max - 2)
  }

  useEffect(() => {
    const ids = coinKey ? coinKey.split('\0') : []
    if (prevKey.current == null) {
      prevKey.current = coinKey
      return
    }
    if (prevKey.current === coinKey) return
    const prev = new Set(prevKey.current ? prevKey.current.split('\0') : [])
    prevKey.current = coinKey
    if (prev.size === 0) return
    setFreshIds(new Set(ids.filter((id) => !prev.has(id))))
  }, [coinKey])

  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const chips = el.querySelectorAll<HTMLElement>('[data-coin-id]')
    const next = new Map<string, number>()
    chips.forEach((node) => {
      const id = node.dataset.coinId
      if (!id) return
      const left = node.offsetLeft
      const prev = positions.current.get(id)
      if (prev != null && prev !== left) {
        const dx = prev - left
        node.style.transition = 'none'
        node.style.transform = `translateX(${dx}px)`
        requestAnimationFrame(() => {
          node.style.transition = 'transform 0.45s ease'
          node.style.transform = ''
        })
      }
      next.set(id, left)
    })
    positions.current = next
    if (freshIds.size > 0) el.scrollTo({ left: 0, behavior: 'smooth' })
  }, [coinKey, freshIds])

  useEffect(() => {
    syncScroll()
    const el = scrollerRef.current
    if (!el) return
    const onScroll = () => syncScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(() => syncScroll())
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
    }
  }, [coins.length])

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const measure = () => setBarH(Math.ceil(bar.getBoundingClientRect().height))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(bar)
    return () => ro.disconnect()
  }, [coins.length, msg, ca])

  function scrollBy(dir: -1 | 1) {
    const el = scrollerRef.current
    if (!el) return
    el.scrollBy({
      left: dir * Math.max(180, el.clientWidth * 0.7),
      behavior: 'smooth',
    })
  }

  function onAdd(e: FormEvent) {
    e.preventDefault()
    const query = ca.trim()
    if (!query) return
    setMsg(null)
    start(async () => {
      try {
        const row = await addCa({ data: { query } })
        onCoinsChange([row, ...coins.filter((c) => c.id !== row.id)])
        setCa('')
        setMsg(`Added $${row.symbol}`)
      } catch (err) {
        setMsg(err instanceof Error ? err.message : String(err))
      }
    })
  }

  return (
    <>
      <div
        ref={barRef}
        className="fixed top-16 right-0 left-0 z-40 border-b border-white/10 bg-[#0d0e13]/95 shadow-[0_10px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl"
      >
        <div className="mx-auto w-full max-w-7xl px-4 py-2.5 md:px-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold tracking-wide text-foreground">
                Launches
              </p>
                <p className="text-[10px] text-muted-foreground">
                {readOnly
                  ? 'Stays pinned while you scroll'
                  : 'Stays pinned while you scroll · drag a token onto a narrative'}
              </p>
            </div>
            {readOnly ? null : (
            <form
              onSubmit={onAdd}
              className="flex min-w-0 flex-1 items-center gap-1.5 sm:max-w-xs sm:flex-initial"
            >
              <input
                value={ca}
                onChange={(e) => setCa(e.target.value)}
                placeholder="Paste CA…"
                className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-brand/40"
              />
              <button
                type="submit"
                disabled={pending || !ca.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:border-brand/30 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
            )}
          </div>
          {msg ? (
            <p className="mb-2 text-[10px] text-muted-foreground">{msg}</p>
          ) : null}
          <div className="relative flex items-center gap-1">
            <button
              type="button"
              aria-label="Scroll launches left"
              disabled={!canLeft}
              onClick={() => scrollBy(-1)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/40 text-foreground transition-colors hover:border-white/20 disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div
              ref={scrollerRef}
              className="flex min-w-0 flex-1 gap-2 overflow-x-auto scroll-smooth pb-1 [scrollbar-color:rgba(255,255,255,0.25)_transparent] [scrollbar-width:thin]"
            >
              {coins.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  No launches indexed — Refresh Pulse or paste a CA.
                </p>
              ) : (
                ordered.map((c) => (
                  <CoinChip
                    key={c.id}
                    coin={c}
                    readOnly={readOnly}
                    fresh={freshIds.has(c.id)}
                    onRemoved={(id) =>
                      onCoinsChange(coins.filter((x) => x.id !== id))
                    }
                  />
                ))
              )}
            </div>
            <button
              type="button"
              aria-label="Scroll launches right"
              disabled={!canRight}
              onClick={() => scrollBy(1)}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-black/40 text-foreground transition-colors hover:border-white/20 disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      {/* Clears the fixed bar. It has to be the first thing in the page. */}
      <div aria-hidden style={{ height: barH }} className="shrink-0" />
    </>
  )
}
