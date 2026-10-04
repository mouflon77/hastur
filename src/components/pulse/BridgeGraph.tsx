import type { GraphPost } from '#/lib/sentiment'
import { storyTimeLabel } from '#/lib/storyLinks'
import type { SignalSource } from '#/data/types'

const SOURCE_ORDER: SignalSource[] = ['news', 'youtube', 'x', 'tiktok', 'sports']

const SOURCE_COLOR: Record<string, string> = {
  news: '#7dd3fc',
  youtube: '#fbca37',
  x: '#c4b5fd',
  tiktok: '#86efac',
  sports: '#fda4af',
}

/**
 * Posts already limited to this narrative. A gold line means the story
 * crossed between two sources. Each node shows when that post landed.
 */
export function BridgeGraph({ posts }: { posts: GraphPost[] }) {
  if (posts.length < 2) {
    return (
      <p className="text-xs text-muted-foreground">
        Not enough posts on this story to draw a bridge yet.
      </p>
    )
  }

  const columns = SOURCE_ORDER.filter((source) =>
    posts.some((p) => p.source === source),
  )
  const grouped = columns.map((source) =>
    posts.filter((p) => p.source === source).slice(0, 8),
  )
  const shown = grouped.flat()
  const width = 640
  const rowH = 48
  const height = Math.max(...grouped.map((g) => g.length), 1) * rowH + 28
  const colW = width / Math.max(columns.length, 1)

  const pos = new Map<string, { x: number; y: number }>()
  grouped.forEach((group, col) => {
    group.forEach((post, row) => {
      pos.set(post.id, {
        x: col * colW + colW / 2,
        y: 22 + row * rowH,
      })
    })
  })

  const heads = grouped.map((group) => group[0]).filter((post) => post != null)
  const seen = new Set<string>()
  const edges: Array<{ a: string; b: string }> = []
  for (const post of shown) {
    for (const head of heads) {
      if (head.source === post.source) continue
      const key = [post.id, head.id].sort().join(':')
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ a: post.id, b: head.id })
    }
  }

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Bridge graph of posts on this story, with the time each one landed"
      >
        {edges.map((edge) => {
          const a = pos.get(edge.a)
          const b = pos.get(edge.b)
          if (!a || !b) return null
          return (
            <line
              key={`${edge.a}-${edge.b}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke="#fbca37"
              strokeWidth={2}
            />
          )
        })}
        {shown.map((post) => {
          const p = pos.get(post.id)
          if (!p) return null
          const color = SOURCE_COLOR[post.source] ?? '#e5e7eb'
          const when = storyTimeLabel(post.occurred_at)
          return (
            <g key={post.id}>
              <circle cx={p.x} cy={p.y} r={5} fill={color} />
              <text
                x={p.x + 10}
                y={p.y - 2}
                fill="rgba(255,255,255,0.82)"
                fontSize="11"
              >
                {(post.label || post.source).slice(0, 32)}
              </text>
              {when ? (
                <text
                  x={p.x + 10}
                  y={p.y + 12}
                  fill="rgba(255,255,255,0.45)"
                  fontSize="9"
                >
                  {when}
                </text>
              ) : null}
            </g>
          )
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-muted-foreground">
        {columns.map((source) => (
          <span key={source} className="inline-flex items-center gap-1.5 capitalize">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ background: SOURCE_COLOR[source] }}
            />
            {source}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-brand" />
          Bridge
        </span>
      </div>
    </div>
  )
}
