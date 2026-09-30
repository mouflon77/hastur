import type { NarrativeOverlay, OverlayPoint } from '#/modules/index/overlay'

function fmtPrice(n: number) {
  if (n >= 1) return `$${n.toFixed(2)}`
  if (n >= 0.01) return `$${n.toFixed(4)}`
  return `$${n.toExponential(2)}`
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
}: {
  points: OverlayPoint[]
  valueOf: (p: OverlayPoint) => number | null
  color: string
  label: string
  formatY: (n: number) => string
  emptyHint: string
}) {
  const series = points.filter((p) => {
    const v = valueOf(p)
    return v != null && v > 0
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
  const pad = { l: 52, r: 20, t: 24, b: 48 }
  const innerW = W - pad.l - pad.r
  const innerH = H - pad.t - pad.b

  const t0 = series[0]!.t
  const t1 = series[series.length - 1]!.t
  const span = Math.max(1, t1 - t0)
  const scale = timeScale(span)
  const vals = series.map((p) => valueOf(p)!)
  const minV = Math.min(...vals)
  const maxV = Math.max(...vals)
  const vSpan = Math.max(maxV - minV, maxV * 0.05, 1e-12)

  const x = (t: number) => pad.l + ((t - t0) / span) * innerW
  const y = (v: number) => pad.t + innerH - ((v - minV) / vSpan) * innerH
  const path = polyline(series, (p) => x(p.t), (p) => y(valueOf(p)!))
  const showDots = series.length <= 14
  const xLabels = [0, 0.25, 0.5, 0.75, 1].map((u) => t0 + span * u)

  return (
    <div className="w-full">
      <div className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: color }}
        />
        {label}
        <span className="ml-auto opacity-70">Scale · {scale}</span>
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
          <text
            x={pad.l - 8}
            y={pad.t + 4}
            textAnchor="end"
            fill={color}
            fillOpacity={0.85}
            fontSize="10"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {formatY(maxV)}
          </text>
          <text
            x={pad.l - 8}
            y={pad.t + innerH}
            textAnchor="end"
            fill={color}
            fillOpacity={0.55}
            fontSize="10"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {formatY(minV)}
          </text>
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

  if (points.length === 0) {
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
          : overlay.priceSource === 'geckoterminal'
            ? ' · GeckoTerminal'
            : overlay.priceSource === 'ticks'
              ? ' · stored ticks'
              : ' · no live price'}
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
              valueOf={(p) => (p.mentions > 0 ? p.mentions : null)}
              color="#fbca37"
              label="Narrative impressions"
              formatY={fmtMentions}
              emptyHint="No impression samples yet for this lore."
            />
          </div>
          <div className="rounded-2xl border border-white/8 bg-black/20 p-3">
            <SingleSeriesChart
              points={points}
              valueOf={(p) => p.price_usd}
              color="#4e95ff"
              label="Token price (USD)"
              formatY={fmtPrice}
              emptyHint="No price samples yet for this mint."
            />
          </div>
        </div>
      </div>
    )
  }

  // Public / no coin — impressions-focused single chart (price omitted when missing)
  const hasPrice =
    !overlay.isDemo &&
    points.some((p) => p.price_usd != null && p.price_usd > 0)

  return (
    <div className="w-full">
      {stats}
      <div className="rounded-2xl border border-white/8 bg-black/20 p-3">
        <SingleSeriesChart
          points={points}
          valueOf={(p) => (p.mentions > 0 ? p.mentions : null)}
          color="#fbca37"
          label="Narrative impressions"
          formatY={fmtMentions}
          emptyHint="No impression samples yet for this lore."
        />
      </div>
      {hasPrice ? (
        <div className="mt-3 rounded-2xl border border-white/8 bg-black/20 p-3">
          <SingleSeriesChart
            points={points}
            valueOf={(p) => p.price_usd}
            color="#4e95ff"
            label="Token price (USD)"
            formatY={fmtPrice}
            emptyHint="No price samples yet."
          />
        </div>
      ) : null}
    </div>
  )
}
