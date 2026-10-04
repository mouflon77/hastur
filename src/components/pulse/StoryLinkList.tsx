import { ExternalLink } from 'lucide-react'
import { SourceBadge } from '#/components/feed/SourceBadge'
import { storyTimeLabel, type StoryLink } from '#/lib/storyLinks'

function LinkRow({ item }: { item: StoryLink }) {
  const title = item.url ? (
    <a
      href={item.url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-start gap-1 font-medium text-foreground hover:text-brand"
    >
      <span>{item.title}</span>
      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
    </a>
  ) : (
    <span className="font-medium text-foreground">{item.title}</span>
  )
  return (
    <li className="flex flex-col gap-1 border-b border-white/6 py-2 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <SourceBadge source={item.source} live />
        <span className="text-[10px] text-muted-foreground">
          {storyTimeLabel(item.occurred_at)}
        </span>
      </div>
      <div className="text-sm leading-snug">{title}</div>
    </li>
  )
}

export function StoryLinkList({
  title,
  hint,
  items,
  empty,
}: {
  title: string
  hint: string
  items: StoryLink[]
  empty: string
}) {
  return (
    <div>
      <h3
        className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
        title={hint}
      >
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-1">
          {items.map((item) => (
            <LinkRow key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  )
}
