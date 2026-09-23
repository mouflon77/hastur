import type { NarrativeOverlay, OverlayPoint } from '#/modules/index/overlay'

function fmtPrice(n: number) {
  if (n >= 1) return `$${n.toFixed(2)}`
  if (n >= 0.01) return `$${n.toFixed(4)}`
  return `$${n.toExponential(2)}`
}

type TimeScale = 'minutes' | 'hours' | 'days'

function timeScale(spanMs: number): TimeScale {
  if (spanMs < 2 * 3600_000) return 'minutes'
  if (spanMs < 72 * 3600_000) return 'hours'
  return 'days'
}

/** Labels relative to window start — minutes → hours → days after 72h. */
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

/** Dual-axis: virality + token price. Adaptive time grain for early lore. */
export function PriceMentionsChart({
  overlay,
}: {
  overlay: NarrativeOverlay
}) {
  const points = overlay.points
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

  const W = 720
  const H = 360
  const pad = { l: 52, r: 56, t: 28, b: 52 }
  const innerW = W - pad.l - pad.r
  const innerH = H - pad.t - pad.b

  const t0 = points[0]!.t
  const t1 = points[points.length - 1]!.t
  const span = Math.max(1, t1 - t0)
  const scale = timeScale(span)
  const maxM = Math.max(1, ...points.map((p) => p.mentions))
  const prices = points
    .map((p) => p.price_usd)
    .filter((p): p is number => p != null && p > 0)
  const minP = prices.length ? Math.min(...prices) : 0
  const maxP = prices.length ? Math.max(...prices) : 1
  const pSpan = Math.max(maxP - minP, maxP * 0.05, 1e-12)

  const x = (t: number) => pad.l + ((t - t0) / span) * innerW
  const yM = (m: number) => pad.t + innerH - (m / maxM) * innerH
  const yP = (p: number) => pad.t + innerH - ((p - minP) / pSpan) * innerH

  const mentionLine = points.filter((p) => p.mentions > 0)
  const priceLine = points.filter((p) => p.price_usd != null && p.price_usd > 0)

  const mentionPath = polyline(mentionLine, (p) => x(p.t), (p) => yM(p.mentions))
  const pricePath = polyline(priceLine, (p) => x(p.t), (p) => yP(p.price_usd!))

  // Fewer dots when dense; always show ends
  const showDots = mentionLine.length <= 12

  const xLabels = [0, 0.25, 0.5, 0.75, 1].map((u) => t0 + span * u)

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-brand" />
            Virality (mentions / 5m)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cool" />
            Token price (USD)
          </span>
        </div>
        <span>
          Scale · {scale}
          {' · '}
          {overlay.mentionSource === 'engagement_ticks'
            ? '5m snapshots'
            : overlay.mentionSource === 'synthetic'
              ? 'early estimate'
              : overlay.mentionSource === 'signals'
                ? 'post times'
                : 'none'}
          {' · '}
          {overlay.isDemo
            ? 'demo mint'
            : overlay.priceSource === 'geckoterminal'
              ? 'GeckoTerminal'
              : overlay.priceSource === 'ticks'
                ? 'price ticks'
                : 'no price yet'}
          {overlay.latestPriceUsd != null
            ? ` · ${fmtPrice(overlay.latestPriceUsd)}`
            : ''}
        </span>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full min-w-[320px]"
          role="img"
          aria-label="Token price versus virality over time"
        >
          <rect x="0" y="0" width={W} height={H} fill="transparent" />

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

          {mentionPath ? (
            <path
              d={mentionPath}
              fill="none"
              stroke="#fbca37"
              strokeWidth="2.25"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          {pricePath && !overlay.isDemo ? (
            <path
              d={pricePath}
              fill="none"
              stroke="#4e95ff"
              strokeWidth="2.25"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}

          {showDots
            ? mentionLine.map((p) => (
                <circle
                  key={`m-${p.t}`}
                  cx={x(p.t)}
                  cy={yM(p.mentions)}
                  r={2.4}
                  fill="#fbca37"
                />
              ))
            : null}
          {!overlay.isDemo && showDots
            ? priceLine.map((p) => (
                <circle
                  key={`p-${p.t}`}
                  cx={x(p.t)}
                  cy={yP(p.price_usd!)}
                  r={2.2}
                  fill="#4e95ff"
                />
              ))
            : null}

          <text
            x={pad.l - 8}
            y={pad.t + 4}
            textAnchor="end"
            fill="rgba(251,202,55,0.85)"
            fontSize="10"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {maxM >= 1000 ? `${(maxM / 1000).toFixed(1)}k` : Math.round(maxM)}
          </text>
          {!overlay.isDemo && prices.length > 0 ? (
            <>
              <text
                x={W - pad.r + 8}
                y={pad.t + 4}
                textAnchor="start"
                fill="rgba(78,149,255,0.9)"
                fontSize="10"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {fmtPrice(maxP)}
              </text>
              <text
                x={W - pad.r + 8}
                y={pad.t + innerH}
                textAnchor="start"
                fill="rgba(78,149,255,0.7)"
                fontSize="10"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {fmtPrice(minP)}
              </text>
            </>
          ) : null}

          {xLabels.map((t) => (
            <text
              key={t}
              x={x(t)}
              y={H - 28}
              textAnchor="middle"
              fill="rgba(227,225,233,0.55)"
              fontSize="10"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {fmtTime(t, t0, scale)}
            </text>
          ))}

          <text
            x={18}
            y={H / 2}
            fill="rgba(251,202,55,0.75)"
            fontSize="11"
            transform={`rotate(-90 18 ${H / 2})`}
            textAnchor="middle"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            Virality
          </text>
          <text
            x={W - 14}
            y={H / 2}
            fill="rgba(78,149,255,0.75)"
            fontSize="11"
            transform={`rotate(90 ${W - 14} ${H / 2})`}
            textAnchor="middle"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            Price USD
          </text>
          <text
            x={W / 2}
            y={H - 8}
            textAnchor="middle"
            fill="rgba(227,225,233,0.55)"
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

function polyline(
  pts: OverlayPoint[],
  xf: (p: OverlayPoint) => number,
  yf: (p: OverlayPoint) => number,
): string | null {
  if (pts.length < 2) return null
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xf(p).toFixed(1)} ${yf(p).toFixed(1)}`)
    .join(' ')
}
