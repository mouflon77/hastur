import { bridgeElement, isSocialSource, type GraphPost } from '#/lib/sentiment'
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
 * Posts already limited to this narrative. Columns are elements.
 * A gold line is a true bridge: social meeting news. Two news outlets
 * sit side by side and do not line to each other. A thicker line is
 * more impressions on the posts it joins.
 */
export function BridgeGraph({ posts }: { posts: GraphPost[] }) {
  if (posts.length < 2) {
    return (
      <p className="text-xs text-muted-foreground">
        Not enough posts on this story to draw a bridge yet.
      </p>
    )
  }

  const grouped: Array<{ key: string; name: string; source: string; posts: GraphPost[] }> = []
  for (const post of posts) {
    const element = bridgeElement(post)
    const column = grouped.find((item) => item.key === element.key)
    if (!column) {
      grouped.push({
        key: element.key,
        name: element.name,
        source: post.source,
        posts: [post],
      })
      continue
    }
    if (column.posts.length < 8) column.posts.push(post)
  }
  grouped.sort((a, b) => {
    const rank = (source: string) => {
      const index = SOURCE_ORDER.indexOf(source as (typeof SOURCE_ORDER)[number])
      return index === -1 ? SOURCE_ORDER.length : index
    }
    return rank(a.source) - rank(b.source) || a.name.localeCompare(b.name)
  })
  const shown = grouped.flatMap((column) => column.posts)
  const width = 640
  const rowH = 48
  const height = Math.max(...grouped.map((column) => column.posts.length), 1) * rowH + 28
  const colW = width / Math.max(grouped.length, 1)

  const pos = new Map<string, { x: number; y: number }>()
  const elementKey = new Map<string, string>()
  grouped.forEach((column, col) => {
    column.posts.forEach((post, row) => {
      pos.set(post.id, {
        x: col * colW + colW / 2,
        y: 22 + row * rowH,
      })
      elementKey.set(post.id, column.key)
    })
  })

  const heads = grouped
    .map((column) => column.posts[0])
    .filter((post) => post != null)
  const seen = new Set<string>()
  const edges: Array<{ a: string; b: string; width: number }> = []
  for (const post of shown) {
    for (const head of heads) {
      if (elementKey.get(head.id) === elementKey.get(post.id)) continue
      const socialNews =
        (isSocialSource(post.source) && head.source === 'news') ||
        (isSocialSource(head.source) && post.source === 'news')
      if (!socialNews) continue
      const key = [post.id, head.id].sort().join(':')
      if (seen.has(key)) continue
      seen.add(key)
      const impressions = (post.engagement ?? 0) + (head.engagement ?? 0)
      const width = impressions > 0 ? Math.min(4.5, 1.4 + Math.log10(impressions)) : 1.6
      edges.push({ a: post.id, b: head.id, width })
    }
  }

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Bridge graph. Columns are elements. A gold line joins social posts to news posts. A thicker line is more impressions."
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
              strokeWidth={edge.width}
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
        {grouped.map((column) => (
          <span key={column.key} className="inline-flex items-center gap-1.5 capitalize">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ background: SOURCE_COLOR[column.source] ?? '#e5e7eb' }}
            />
            {column.name}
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
