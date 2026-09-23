import type { NarrativeCard } from '#/data/types'

type Point = { day: number; mentions: number }

/** Build a simple rise → peak → dust curve scaled to this narrative. */
export function buildLifecycleSeries(narrative: NarrativeCard): Point[] {
  const peakDay = narrative.stage === 'early' ? 16 : narrative.stage === 'forming' ? 12 : 10
  const peakMentions = Math.max(8, Math.round(narrative.attention)) * 1000
  const points: Point[] = []

  for (let day = 0; day <= 30; day += 0.5) {
    let mentions = 0
    if (day <= peakDay) {
      const t = day / peakDay
      mentions = peakMentions * Math.pow(t, 1.35)
    } else {
      const t = (day - peakDay) / (30 - peakDay)
      // Fast drop then long tail toward dust
      mentions = peakMentions * Math.pow(1 - t, 2.2) * (1 - t * 0.35)
    }
    // Nudge by gap/velocity so curves aren't identical
    const nudge =
      1 +
      (narrative.gap - 50) * 0.002 +
      (narrative.velocity - 50) * 0.0015
    points.push({
      day,
      mentions: Math.max(0, mentions * nudge),
    })
  }
  return points
}

function colorAt(t: number): string {
  // pink → hastur yellow → cyan → green along the lifecycle
  if (t < 0.33) {
    const u = t / 0.33
    return lerpColor('#ff4d8d', '#fbca37', u)
  }
  if (t < 0.55) {
    const u = (t - 0.33) / 0.22
    return lerpColor('#fbca37', '#f5f5f5', u)
  }
  if (t < 0.75) {
    const u = (t - 0.55) / 0.2
    return lerpColor('#f5f5f5', '#4ec4ff', u)
  }
  const u = (t - 0.75) / 0.25
  return lerpColor('#4ec4ff', '#2ecc71', u)
}

function lerpColor(a: string, b: string, t: number) {
  const pa = hex(a)
  const pb = hex(b)
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * t)
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * t)
  const bl = Math.round(pa[2] + (pb[2] - pa[2]) * t)
  return `rgb(${r},${g},${bl})`
}

function hex(h: string): [number, number, number] {
  const n = h.replace('#', '')
  return [
    Number.parseInt(n.slice(0, 2), 16),
    Number.parseInt(n.slice(2, 4), 16),
    Number.parseInt(n.slice(4, 6), 16),
  ]
}

export function LifecycleChart({ narrative }: { narrative: NarrativeCard }) {
  const series = buildLifecycleSeries(narrative)
  const peak = series.reduce((a, b) => (b.mentions > a.mentions ? b : a))
  const maxY = Math.max(10000, Math.ceil(peak.mentions / 10000) * 10000)

  const W = 720
  const H = 380
  const pad = { l: 56, r: 24, t: 36, b: 48 }
  const innerW = W - pad.l - pad.r
  const innerH = H - pad.t - pad.b

  const x = (day: number) => pad.l + (day / 30) * innerW
  const y = (m: number) => pad.t + innerH - (m / maxY) * innerH

  const riseEnd = series.find((p) => p.day >= peak.day) ?? peak
  const areaPath = [
    `M ${x(0)} ${y(0)}`,
    ...series
      .filter((p) => p.day <= peak.day)
      .map((p) => `L ${x(p.day)} ${y(p.mentions)}`),
    `L ${x(riseEnd.day)} ${y(0)} Z`,
  ].join(' ')

  const yTicks = Array.from({ length: 11 }, (_, i) => (maxY / 10) * i)
  const xTicks = Array.from({ length: 16 }, (_, i) => i * 2)

  return (
    <div className="w-full overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[320px]"
        role="img"
        aria-label="Attention sentiment lifecycle analysis"
      >
        <rect x="0" y="0" width={W} height={H} fill="transparent" />

        {/* Grid */}
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={y(tick)}
              y2={y(tick)}
              stroke="rgba(255,255,255,0.06)"
            />
            <text
              x={pad.l - 10}
              y={y(tick) + 4}
              textAnchor="end"
              fill="rgba(227,225,233,0.55)"
              fontSize="10"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {(tick / 1000).toFixed(0)}k
            </text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line
              x1={x(tick)}
              x2={x(tick)}
              y1={pad.t}
              y2={H - pad.b}
              stroke="rgba(255,255,255,0.04)"
            />
            <text
              x={x(tick)}
              y={H - pad.b + 18}
              textAnchor="middle"
              fill="rgba(227,225,233,0.55)"
              fontSize="10"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {tick}
            </text>
          </g>
        ))}

        {/* Rise fill */}
        <path d={areaPath} fill="rgba(46,204,113,0.18)" />

        {/* Dotted curve */}
        {series.map((p, i) => {
          const t = i / (series.length - 1)
          return (
            <circle
              key={i}
              cx={x(p.day)}
              cy={y(p.mentions)}
              r={2.1}
              fill={colorAt(t)}
            />
          )
        })}

        {/* Peak halo */}
        <circle
          cx={x(peak.day)}
          cy={y(peak.mentions)}
          r={10}
          fill="rgba(255,255,255,0.08)"
          stroke="rgba(255,255,255,0.35)"
          strokeWidth="1"
        />

        {/* Labels */}
        <text
          x={x(peak.day * 0.45)}
          y={y(peak.mentions * 0.45)}
          fill="#e3e1e9"
          fontSize="12"
          fontStyle="italic"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Rise to Peak
        </text>
        <text
          x={x(peak.day) + 12}
          y={y(peak.mentions) - 8}
          fill="#ffffff"
          fontSize="12"
          fontWeight="700"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Attention Peak ({Math.round(peak.mentions / 1000)}K Mentions)
        </text>
        <text
          x={x(24)}
          y={y(maxY * 0.12)}
          fill="#e3e1e9"
          fontSize="12"
          fontStyle="italic"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Turns to Dust (0 Mentions)
        </text>

        {/* Axis titles */}
        <text
          x={18}
          y={H / 2}
          fill="rgba(227,225,233,0.7)"
          fontSize="11"
          transform={`rotate(-90 18 ${H / 2})`}
          textAnchor="middle"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Attention Volume (Mentions)
        </text>
        <text
          x={W / 2}
          y={H - 8}
          fill="rgba(227,225,233,0.7)"
          fontSize="11"
          textAnchor="middle"
          fontFamily="Plus Jakarta Sans, sans-serif"
        >
          Time (Days)
        </text>
      </svg>
    </div>
  )
}
