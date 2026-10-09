import type { ReactNode } from 'react'

const YELLOW = '#fbca37'
const INK = '#090a0f'
const PANEL = '#12141c'
const TEXT = '#e3e1e9'
const MUTED = '#9e8e7c'
const HAIR = 'rgba(255,255,255,0.14)'

function Diagram({
  label,
  children,
  viewBox = '0 0 360 156',
}: {
  label: string
  children: ReactNode
  viewBox?: string
}) {
  return (
    <figure className="overflow-hidden rounded-xl border border-brand/30 bg-[#090a0f]">
      <svg viewBox={viewBox} className="h-auto w-full" role="img" aria-label={label}>
        {children}
      </svg>
    </figure>
  )
}

export function SignalDiagram() {
  const earlier = [
    [36, 68],
    [78, 52],
    [118, 74],
    [52, 108],
    [104, 112],
    [132, 96],
  ]
  const now = [
    [248, 78],
    [262, 70],
    [276, 76],
    [256, 92],
    [272, 96],
    [286, 88],
  ]
  return (
    <Diagram label="Posts on a story start scattered, then pull onto one meaning. That tightening is Signal.">
      <rect x="12" y="16" width="150" height="124" rx="12" fill={PANEL} stroke={HAIR} />
      <rect x="198" y="16" width="150" height="124" rx="12" fill={PANEL} stroke={YELLOW} strokeOpacity="0.45" />
      <text x="24" y="36" fill={MUTED} fontSize="12" fontFamily="inherit">
        An hour ago
      </text>
      <text x="210" y="36" fill={YELLOW} fontSize="12" fontFamily="inherit">
        Now
      </text>
      {earlier.map(([x, y]) => (
        <circle key={`e-${x}-${y}`} cx={x} cy={y} r="5" fill={MUTED} />
      ))}
      {now.map(([x, y]) => (
        <circle key={`n-${x}-${y}`} cx={x} cy={y} r="5" fill={YELLOW} />
      ))}
      <path d="M168 78 H190" stroke={YELLOW} strokeWidth="2" />
      <path d="M184 72 L194 78 L184 84" fill="none" stroke={YELLOW} strokeWidth="2" />
    </Diagram>
  )
}

export function FringeDiagram() {
  return (
    <Diagram
      viewBox="0 0 360 188"
      label="Fringe stays inside its niche until news and YouTube pick it up. Above 1, it has left the bubble."
    >
      <circle cx="78" cy="62" r="40" fill={PANEL} stroke={MUTED} strokeWidth="1.5" />
      <circle
        cx="78"
        cy="62"
        r="52"
        fill="none"
        stroke={YELLOW}
        strokeWidth="1.5"
        strokeDasharray="4 4"
        opacity="0.7"
      />
      <text x="78" y="58" textAnchor="middle" fill={TEXT} fontSize="13" fontFamily="inherit">
        X
      </text>
      <text x="78" y="74" textAnchor="middle" fill={MUTED} fontSize="10" fontFamily="inherit">
        niche
      </text>
      <line x1="128" y1="40" x2="214" y2="28" stroke={YELLOW} strokeWidth="2" />
      <line x1="126" y1="84" x2="214" y2="96" stroke={YELLOW} strokeWidth="2" />
      <circle cx="224" cy="26" r="5" fill={YELLOW} />
      <circle cx="224" cy="100" r="5" fill={YELLOW} />
      <text x="236" y="30" fill={TEXT} fontSize="12" fontFamily="inherit">
        News
      </text>
      <text x="236" y="104" fill={TEXT} fontSize="12" fontFamily="inherit">
        YouTube
      </text>
      <line x1="24" y1="164" x2="336" y2="164" stroke={HAIR} strokeWidth="4" strokeLinecap="round" />
      <line x1="180" y1="156" x2="180" y2="172" stroke={YELLOW} strokeWidth="2" />
      <circle cx="260" cy="164" r="5" fill={YELLOW} />
      <text x="20" y="150" fill={MUTED} fontSize="11" fontFamily="inherit">
        0
      </text>
      <text x="180" y="150" textAnchor="middle" fill={YELLOW} fontSize="11" fontFamily="inherit">
        1
      </text>
      <text x="272" y="150" fill={TEXT} fontSize="11" fontFamily="inherit">
        leaked
      </text>
    </Diagram>
  )
}

export function VelocityDiagram() {
  return (
    <Diagram label="Velocity compares this story's engagement slope with its usual pace. 1× is normal. A steeper yellow line is faster.">
      <line x1="36" y1="28" x2="36" y2="124" stroke={HAIR} strokeWidth="1.5" />
      <line x1="36" y1="124" x2="332" y2="124" stroke={HAIR} strokeWidth="1.5" />
      <text x="44" y="24" fill={MUTED} fontSize="10" fontFamily="inherit">
        engagement
      </text>
      <text x="292" y="146" fill={MUTED} fontSize="10" fontFamily="inherit">
        time
      </text>
      <path d="M36 118 C120 112, 200 104, 300 96" fill="none" stroke={MUTED} strokeWidth="2.5" />
      <path d="M36 118 C90 108, 150 70, 220 36" fill="none" stroke={YELLOW} strokeWidth="2.5" />
      <circle cx="300" cy="96" r="4" fill={MUTED} />
      <circle cx="220" cy="36" r="4" fill={YELLOW} />
      <text x="248" y="88" fill={MUTED} fontSize="12" fontFamily="inherit">
        usual · 1×
      </text>
      <text x="228" y="32" fill={YELLOW} fontSize="12" fontFamily="inherit">
        this story
      </text>
    </Diagram>
  )
}

export function BridgeDiagram() {
  const x = 78
  const newsA = 188
  const newsB = 300
  const xPosts = [
    { y: 52, r: 6.5, n: '12k' },
    { y: 84, r: 5, n: '4k' },
    { y: 116, r: 4, n: '900' },
    { y: 148, r: 3, n: '80' },
  ]
  const lines: Array<[number, number, number, number, number]> = [
    [x, 52, newsA, 64, 3.2],
    [x, 52, newsB, 88, 3.2],
    [x, 84, newsA, 64, 2.2],
    [x, 116, newsA, 112, 1.6],
  ]
  return (
    <Diagram
      viewBox="0 0 360 196"
      label="How to read a bridge. Columns are elements. Dots are posts, labelled with impressions. A gold line means a social post met a news post. Two news columns do not connect to each other."
    >
      <text x={x} y="24" textAnchor="middle" fill={YELLOW} fontSize="13" fontFamily="inherit" fontWeight="700">
        X
      </text>
      <text x={newsA} y="24" textAnchor="middle" fill={TEXT} fontSize="13" fontFamily="inherit">
        News
      </text>
      <text x={newsB} y="24" textAnchor="middle" fill={TEXT} fontSize="13" fontFamily="inherit">
        News
      </text>
      {lines.map(([x1, y1, x2, y2, width]) => (
        <line
          key={`${y1}-${x2}-${y2}`}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={YELLOW}
          strokeWidth={width}
        />
      ))}
      {xPosts.map((post) => (
        <g key={`x-${post.y}`}>
          <text
            x={x - 16}
            y={post.y + 3}
            textAnchor="end"
            fill={MUTED}
            fontSize="10"
            fontFamily="inherit"
          >
            {post.n}
          </text>
          <circle cx={x} cy={post.y} r={post.r} fill={post.n === '80' ? MUTED : YELLOW} />
        </g>
      ))}
      {[
        { y: 64, r: 5.5, n: '6k' },
        { y: 112, r: 4, n: '1k' },
      ].map((post) => (
        <g key={`a-${post.y}`}>
          <circle cx={newsA} cy={post.y} r={post.r} fill={TEXT} />
          <text x={newsA + 14} y={post.y + 3} fill={MUTED} fontSize="10" fontFamily="inherit">
            {post.n}
          </text>
        </g>
      ))}
      <circle cx={newsB} cy={88} r={5} fill={TEXT} />
      <text x={newsB + 14} y={91} fill={MUTED} fontSize="10" fontFamily="inherit">
        2k
      </text>
      <text x={x} y="178" textAnchor="middle" fill={MUTED} fontSize="10" fontFamily="inherit">
        4 posts
      </text>
    </Diagram>
  )
}

export function R0Diagram() {
  return (
    <Diagram label="R subscript 0 under 1 stays Early, from 1 to 2 is Forming, and above 2 is Outbreak. It is beta divided by gamma.">
      <rect x="16" y="28" width="100" height="64" rx="10" fill={PANEL} stroke={MUTED} />
      <rect x="124" y="28" width="100" height="64" rx="10" fill={PANEL} stroke={YELLOW} />
      <rect x="232" y="28" width="112" height="64" rx="10" fill={YELLOW} />
      <text x="66" y="52" textAnchor="middle" fill={TEXT} fontSize="13" fontFamily="inherit">
        Early
      </text>
      <text x="66" y="72" textAnchor="middle" fill={MUTED} fontSize="11" fontFamily="inherit">
        under 1
      </text>
      <text x="174" y="52" textAnchor="middle" fill={YELLOW} fontSize="13" fontFamily="inherit">
        Forming
      </text>
      <text x="174" y="72" textAnchor="middle" fill={MUTED} fontSize="11" fontFamily="inherit">
        1 to 2
      </text>
      <text x="288" y="52" textAnchor="middle" fill={INK} fontSize="13" fontFamily="inherit" fontWeight="700">
        Outbreak
      </text>
      <text x="288" y="72" textAnchor="middle" fill={INK} fontSize="11" fontFamily="inherit">
        above 2
      </text>
      <text x="16" y="124" fill={TEXT} fontSize="18" fontFamily="inherit">
        R
        <tspan fontSize="11" dy="5">
          0
        </tspan>
        <tspan fontSize="18" dy="-5">
          {' '}
          = β / γ
        </tspan>
      </text>
      <text x="168" y="122" fill={MUTED} fontSize="11" fontFamily="inherit">
        spread ÷ fade
      </text>
    </Diagram>
  )
}
