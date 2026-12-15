import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { fetchGeckoCandles, type GeckoSeries } from '#/lib/geckoCandles'
import type { NarrativeOverlay, OverlayPoint } from '#/modules/index/overlay'
import { recordLaunchValuationFn } from '#/server/overlay'

function fmtPrice(n: number) {
  if (n >= 1) return `$${n.toFixed(2)}`
  if (n >= 0.01) return `$${n.toFixed(4)}`
  return `$${n.toExponential(2)}`
}

function fmtMcap(n: number) {
  if (!Number.isFinite(n) || n <= 0) return '$0'
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) {
    return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`
  }
  if (n >= 1_000) return `$${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`
  return `$${Math.round(n)}`
}

function fmtAxisCount(n: number) {
  if (!Number.isFinite(n) || n === 0) return '0'
  const abs = Math.abs(n)
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (abs >= 1000) return `${(n / 1000).toFixed(abs >= 10_000 ? 0 : 1)}k`
  if (abs >= 10) return String(Math.round(n))
  if (abs >= 1) return Number.isInteger(n) ? String(n) : n.toFixed(1)
  return n.toPrecision(2)
}

function fmtMentions(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(Math.round(n))
}

type TimeScale = 'minutes' | 'hours' | 'days'

function timeScale(spanMs: number): TimeScale {
  if (spanMs < 2 * 3600_000) return 'minutes'
  if (spanMs < 72 * 3600_000) return 'hours'
  return 'days'
}

function fmtTime(t: number, t0: number, scale: TimeScale) {
  const delta = Math.max(0, t - t0)
  if (scale === 'minutes') {
    const m = Math.round(delta / 60_000)
    return m === 0 ? 'now' : `+${m}m`
  }
  if (scale === 'hours') {
    const h = delta / 3600_000
    if (h < 1) return `+${Math.round(delta / 60_000)}m`
    return `+${h < 10 ? h.toFixed(1) : Math.round(h)}h`
  }
  const d = delta / (24 * 3600_000)
  return d < 1 ? `+${Math.round(delta / 3600_000)}h` : `+${d.toFixed(d < 10 ? 1 : 0)}d`
}

function axisTitle(scale: TimeScale) {
  if (scale === 'minutes') return 'Time (minutes since first sight)'
  if (scale === 'hours') return 'Time (hours since first sight)'
  return 'Time (days since first sight)'
}

function mergePricePoints(
  primary: OverlayPoint[],
  fallback: OverlayPoint[],
): OverlayPoint[] {
  const byTime = new Map<number, OverlayPoint>()
  for (const point of [...fallback, ...primary]) {
    if (point.price_usd == null || point.price_usd <= 0) continue
    byTime.set(point.t, point)
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t)
}

/** Impressions now vs ~1 hour earlier on the series. */
export function impressionsHourDelta(points: OverlayPoint[]): {
  now: number
  then: number | null
  delta: number | null
} {
  const withM = points.filter((p) => p.mentions > 0)
  if (!withM.length) return { now: 0, then: null, delta: null }
  const last = withM[withM.length - 1]!
  const target = last.t - 3600_000
  let then: OverlayPoint | null = null
  for (const p of withM) {
    if (p.t <= target) then = p
  }
  if (!then || last.t - then.t < 45 * 60_000) {
    return { now: last.mentions, then: null, delta: null }
  }
  return {
    now: last.mentions,
    then: then.mentions,
    delta: last.mentions - then.mentions,
  }
}

function niceCeil(n: number): number {
  if (n <= 2) return 2
  if (n <= 5) return 5
  if (n <= 10) return 10
  if (n <= 25) return 25
  if (n <= 50) return 50
  if (n <= 100) return 100
  const pow = Math.pow(10, Math.floor(Math.log10(n)))
  const m = n / pow
  const step = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10
  return step * pow
}

/** Tightest band that still holds most of the points. Spikes fall outside it. */
function densestBand(
  sorted: number[],
  coverage: number,
  log: boolean,
): { lo: number; hi: number } {
  const n = sorted.length
  const span = Math.max(1, Math.round(n * coverage) - 1)
  let bestLo = sorted[0]!
  let bestHi = sorted[n - 1]!
  let bestWidth = Infinity
  for (let i = 0; i + span < n; i++) {
    const lo = sorted[i]!
    const hi = sorted[i + span]!
    const width = log && lo > 0 ? Math.log(hi / lo) : hi - lo
    if (width < bestWidth) {
      bestWidth = width
      bestLo = lo
      bestHi = hi
    }
  }
  return { lo: bestLo, hi: bestHi }
}

/**
 * Axis follows the band where the series actually spends its time.
 * A launch wick cannot pin every later move to the floor.
 */
function yDomain(
  vals: number[],
  mode: 'fit' | 'log',
): { min: number; max: number; log: boolean } {
  const sorted = [...vals].sort((a, b) => a - b)
  const useLog = mode === 'log' && sorted[0]! > 0
  const band =
    sorted.length >= 8
      ? densestBand(sorted, 0.8, useLog)
      : { lo: sorted[0]!, hi: sorted[sorted.length - 1]! }

  if (useLog) {
    let lo = band.lo
    let hi = Math.max(band.hi, lo * 1.001)
    if (hi / lo < 1.06) {
      const mid = Math.sqrt(lo * hi)
      lo = mid / 1.06
      hi = mid * 1.06
    }
    const logLo = Math.log(lo)
    const logHi = Math.log(hi)
    const pad = (logHi - logLo) * 0.08
    return { min: Math.exp(logLo - pad), max: Math.exp(logHi + pad), log: true }
  }

  const span = band.hi - band.lo
  if (!(span > Math.max(Math.abs(band.hi) * 0.04, 1e-18))) {
    const top = niceCeil(Math.max(band.hi * 1.25, band.hi + 1, 2))
    return { min: 0, max: top, log: false }
  }
  const pad = span * 0.12
  const min = band.lo >= 0 && band.lo <= span * 1.2 ? 0 : band.lo - pad
  return { min, max: band.hi + pad, log: false }
}

function polyline(
  pts: OverlayPoint[],
  xf: (p: OverlayPoint) => number,
  yf: (p: OverlayPoint) => number,
): string | null {
  if (pts.length < 2) return null
  return pts
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'} ${xf(p).toFixed(1)} ${yf(p).toFixed(1)}`,
    )
    .join(' ')
}

function SingleSeriesChart({
  points,
  valueOf,
  color,
  label,
  formatY,
  emptyHint,
  yMode = 'fit',
}: {
  points: OverlayPoint[]
  valueOf: (p: OverlayPoint) => number | null
  color: string
  label: string
  formatY: (n: number) => string
  emptyHint: string
  yMode?: 'fit' | 'log'
}) {
  const series = points.filter((p) => {
    const v = valueOf(p)
    if (v == null || !Number.isFinite(v)) return false
    return yMode === 'log' ? v > 0 : v >= 0
  })
  if (series.length === 0) {
    return (
      <div className="rounded-2xl border border-white/8 bg-black/25 px-4 py-10 text-center text-sm text-muted-foreground">
        {emptyHint}
      </div>
    )
  }

  const W = 720
  const H = 280
  const pad = { l: 64, r: 16, t: 24, b: 48 }
  const innerW = W - pad.l - pad.r
  const innerH = H - pad.t - pad.b

  const t0 = series[0]!.t
  const t1 = series[series.length - 1]!.t
  const span = Math.max(1, t1 - t0)
  const scale = timeScale(span)
  const vals = series.map((p) => valueOf(p)!)
  const domain = yDomain(vals, yMode)
  const logLo = domain.log ? Math.log(domain.min) : 0
  const logHi = domain.log ? Math.log(domain.max) : 1

  const x = (t: number) => pad.l + ((t - t0) / span) * innerW
  const y = (v: number) => {
    const u = domain.log
      ? (Math.log(Math.max(v, domain.min)) - logLo) / (logHi - logLo)
      : (v - domain.min) / (domain.max - domain.min)
    return pad.t + innerH - Math.min(1, Math.max(0, u)) * innerH
  }
  const yTickValue = (u: number) =>
    domain.log
      ? Math.exp(logLo + u * (logHi - logLo))
      : domain.min + u * (domain.max - domain.min)
  const path = polyline(series, (p) => x(p.t), (p) => y(valueOf(p)!))
  const showDots = series.length <= 14
  const xLabels = [0, 0.25, 0.5, 0.75, 1].map((u) => t0 + span * u)

  return (
    <div className="w-full">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="truncate">{label}</span>
        </div>
        <span className="shrink-0 opacity-70">Scale · {scale}</span>
      </div>
      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full min-w-[280px]"
          role="img"
          aria-label={label}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((u) => {
            const yy = pad.t + innerH * (1 - u)
            return (
              <line
                key={u}
                x1={pad.l}
                x2={W - pad.r}
                y1={yy}
                y2={yy}
                stroke="rgba(255,255,255,0.06)"
              />
            )
          })}
          {path ? (
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeWidth="2.25"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          {showDots
            ? series.map((p) => (
                <circle
                  key={p.t}
                  cx={x(p.t)}
                  cy={y(valueOf(p)!)}
                  r={2.4}
                  fill={color}
                />
              ))
            : null}
          {[1, 0.5, 0].map((u) => (
            <text
              key={u}
              x={pad.l - 8}
              y={pad.t + innerH * (1 - u) + 3}
              textAnchor="end"
              fill={color}
              fillOpacity={u === 1 ? 0.9 : 0.55}
              fontSize="10"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {formatY(yTickValue(u))}
            </text>
          ))}
          {xLabels.map((t) => (
            <text
              key={t}
              x={x(t)}
              y={H - 24}
              textAnchor="middle"
              fill="rgba(227,225,233,0.55)"
              fontSize="10"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {fmtTime(t, t0, scale)}
            </text>
          ))}
          <text
            x={W / 2}
            y={H - 6}
            textAnchor="middle"
            fill="rgba(227,225,233,0.45)"
            fontSize="10"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {axisTitle(scale)}
          </text>
        </svg>
      </div>
    </div>
  )
}

function TokenPriceChart({
  fdvUsd,
  athFdvUsd,
  loading,
  points,
}: {
  points: OverlayPoint[]
  fdvUsd: number | null
  athFdvUsd: number | null
  loading: boolean
}) {
  return (
    <div className="w-full">
      <p className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <span>
          <span className="text-muted-foreground">FDV · </span>
          <span className="num font-semibold text-brand">
            {fdvUsd != null ? fmtMcap(fdvUsd) : loading ? '…' : '—'}
          </span>
        </span>
        <span>
          <span className="text-muted-foreground">ATH · </span>
          <span className="num font-semibold text-cool">
            {athFdvUsd != null ? fmtMcap(athFdvUsd) : loading ? '…' : '—'}
          </span>
        </span>
      </p>
      <SingleSeriesChart
        points={points}
        valueOf={(p) => p.price_usd}
        color="#4e95ff"
        label="Token price (USD)"
        formatY={fmtPrice}
        yMode="log"
        emptyHint={
          loading
            ? 'Loading the price…'
            : 'No price recorded for this token yet.'
        }
      />
    </div>
  )
}

const PRICE_FEED_LABELS: Record<string, string> = {
  coingecko: 'CoinGecko',
  dexscreener: 'DexScreener',
  geckoterminal: 'GeckoTerminal',
  alchemy: 'Alchemy',
}

/**
 * Which provider priced the coin in its last coin run. Coins priced before
 * source tracking show as not recorded.
 */
function PriceFeedTag({ source }: { source: string | null | undefined }) {
  const label = source
    ? (PRICE_FEED_LABELS[source] ?? source)
    : 'not recorded yet'
  return (
    <div className="mt-2 flex justify-end">
      <span className="rounded-full border border-white/10 bg-black/25 px-2.5 py-1 text-[10px] text-muted-foreground">
        Price feed · <span className="font-semibold text-foreground">{label}</span>
      </span>
    </div>
  )
}

/**
 * Virality / price charts.
 * Admin + coin → side-by-side panels so impressions stay readable.
 */
export function PriceMentionsChart({
  overlay,
  split = false,
}: {
  overlay: NarrativeOverlay
  /** Admin compare mode: impressions | price side by side */
  split?: boolean
}) {
  const points = overlay.points
  const hour = impressionsHourDelta(points)
  const mint =
    overlay.launch &&
    !overlay.isDemo &&
    (overlay.launch.chain === 'solana' || overlay.launch.venue === 'pumpfun')
      ? overlay.launch.address
      : null
  const [market, setMarket] = useState<GeckoSeries | null>(null)
  const recordValuation = useServerFn(recordLaunchValuationFn)
  const launchId = overlay.launch?.id ?? null
  const storedSupply = overlay.launch?.total_supply ?? null

  useEffect(() => {
    if (!mint) {
      setMarket(null)
      return
    }
    let cancelled = false
    async function load() {
      try {
        const rows = await fetchGeckoCandles(mint!)
        if (cancelled) return
        setMarket(rows)
        if (!launchId) return
        const supply =
          storedSupply != null && storedSupply > 0 ? storedSupply : null
        const last = rows.candles[rows.candles.length - 1]
        const geckoAth =
          rows.athPriceUsd != null && rows.athPriceUsd > 0
            ? supply != null
              ? rows.athPriceUsd * supply
              : rows.fdvUsd != null &&
                  last != null &&
                  last.price_usd > 0
                ? (rows.athPriceUsd / last.price_usd) * rows.fdvUsd
                : null
            : null
        if (rows.fdvUsd != null || geckoAth != null) {
          void recordValuation({
            data: {
              launchId,
              fdvUsd: rows.fdvUsd,
              athFdvUsd: geckoAth,
            },
          }).catch(() => {})
        }
      } catch {
        if (!cancelled)
          setMarket({
            candles: [],
            mcapUsd: null,
            fdvUsd: null,
            athPriceUsd: null,
          })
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
  }, [mint, launchId, storedSupply, recordValuation])

  const geckoPoints: OverlayPoint[] = (market?.candles ?? []).map((c) => ({
    t: c.t,
    mentions: 0,
    price_usd: c.price_usd,
  }))
  const tickPoints: OverlayPoint[] = points.flatMap((point) =>
    point.price_usd != null && point.price_usd > 0
      ? [{ t: point.t, mentions: 0, price_usd: point.price_usd }]
      : [],
  )
  // A full candle series is the chart. One candle, or none, falls back to the
  // prices the coin run stored, so the line still appears.
  const pricePoints =
    geckoPoints.length >= 2
      ? geckoPoints
      : mergePricePoints(geckoPoints, tickPoints)
  const supply =
    overlay.launch?.total_supply != null && overlay.launch.total_supply > 0
      ? overlay.launch.total_supply
      : null
  const fdvUsd = overlay.launch?.final_fdv_usd ?? market?.fdvUsd ?? null
  const geckoAthFdv =
    market?.athPriceUsd != null && market.athPriceUsd > 0
      ? supply != null
        ? market.athPriceUsd * supply
        : fdvUsd != null &&
            market.candles.length > 0 &&
            market.candles[market.candles.length - 1]!.price_usd > 0
          ? (market.athPriceUsd /
              market.candles[market.candles.length - 1]!.price_usd) *
            fdvUsd
          : null
      : null
  const athFdvUsd = (() => {
    const candidates = [
      overlay.launch?.ath_fdv_usd,
      geckoAthFdv,
      fdvUsd,
    ].filter((n): n is number => n != null && Number.isFinite(n) && n > 0)
    return candidates.length ? Math.max(...candidates) : null
  })()
  const marketLoading = mint != null && market == null
  const robinhood =
    overlay.launch?.chain === 'robinhood' || overlay.launch?.venue === 'pons'
  const hasPrice =
    !overlay.isDemo &&
    overlay.launch != null &&
    (mint != null || pricePoints.length > 0 || robinhood)

  if (points.length === 0 && !hasPrice) {
    return (
      <div className="rounded-2xl border border-white/8 bg-black/25 px-4 py-10 text-center text-sm text-muted-foreground">
        No mention or price samples yet for this lore.
        {overlay.isDemo ? (
          <span className="mt-2 block text-brand">
            Linked launch is a demo mint — not live market data.
          </span>
        ) : null}
      </div>
    )
  }

  const deltaLabel =
    hour.delta == null
      ? 'Δ1h · need ≥1h of samples'
      : `${hour.delta >= 0 ? '+' : ''}${fmtMentions(hour.delta)} vs 1h ago`

  const stats = (
    <div className="mb-3 flex flex-wrap gap-2 text-xs">
      <div className="rounded-full border border-brand/25 bg-brand/10 px-3 py-1.5">
        <span className="text-muted-foreground">Impressions · </span>
        <span className="num font-semibold text-brand">
          {fmtMentions(hour.now)}
        </span>
      </div>
      <div
        className={`rounded-full border px-3 py-1.5 ${
          hour.delta == null
            ? 'border-white/10 bg-black/25 text-muted-foreground'
            : hour.delta >= 0
              ? 'border-signal/30 bg-signal/10 text-signal'
              : 'border-risk/30 bg-risk/10 text-risk'
        }`}
      >
        <span className="num font-semibold">{deltaLabel}</span>
      </div>
      <span className="self-center text-[10px] text-muted-foreground">
        {overlay.mentionSource === 'engagement_ticks'
          ? '5m snapshots'
          : overlay.mentionSource === 'synthetic'
            ? 'early estimate'
            : overlay.mentionSource === 'signals'
              ? 'post times'
              : 'none'}
        {overlay.isDemo
          ? ' · demo mint'
          : marketLoading
            ? ' · loading price'
              : pricePoints.length
              ? geckoPoints.length
                ? ' · GeckoTerminal 5m'
                : ' · recorded prices'
              : ' · no price yet'}
      </span>
    </div>
  )

  if (split && !overlay.isDemo && overlay.launch) {
    return (
      <div className="w-full">
        {stats}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-white/8 bg-black/20 p-3">
            <SingleSeriesChart
              points={points}
              valueOf={(p) => p.mentions}
              color="#fbca37"
              label="Narrative impressions"
              formatY={fmtAxisCount}
              yMode="fit"
              emptyHint="No impression samples yet for this lore."
            />
          </div>
          <div className="rounded-2xl border border-white/8 bg-black/20 p-3">
            <TokenPriceChart
              points={pricePoints}
              fdvUsd={fdvUsd}
              athFdvUsd={athFdvUsd}
              loading={marketLoading}
            />
            <PriceFeedTag source={overlay.launch?.price_source} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="w-full">
      {stats}
      <div className="rounded-2xl border border-white/8 bg-black/20 p-3">
        <SingleSeriesChart
          points={points}
          valueOf={(p) => p.mentions}
          color="#fbca37"
          label="Narrative impressions"
          formatY={fmtAxisCount}
          yMode="fit"
          emptyHint="No impression samples yet for this lore."
        />
      </div>
      {hasPrice ? (
        <div className="mt-3 rounded-2xl border border-white/8 bg-black/20 p-3">
          <TokenPriceChart
            points={pricePoints}
            fdvUsd={fdvUsd}
            athFdvUsd={athFdvUsd}
            loading={marketLoading}
          />
          <PriceFeedTag source={overlay.launch?.price_source} />
        </div>
      ) : null}
    </div>
  )
}
