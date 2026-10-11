import { useState } from 'react'
import type { NarrativeTrend, PostKind } from '#/data/types'
import { defaultCoverSrc } from '#/lib/postCover'

const TREND_LABEL: Record<NarrativeTrend, string> = {
  up: 'Up since the last check',
  down: 'Down since the last check',
  flat: 'No change since the last check',
}

const TREND_SRC: Record<NarrativeTrend, string> = {
  up: '/brand/trend/up.png',
  down: '/brand/trend/down.png',
  flat: '/brand/trend/equal.png',
}

/** Source icon. The score direction sits in the folded corner. */
export function NarrativeMark({
  kind,
  src,
  trend,
}: {
  kind: PostKind
  src: string | null
  trend: NarrativeTrend
}) {
  const fallback = defaultCoverSrc(kind)
  const [failed, setFailed] = useState(false)
  const shown = !failed && src ? src : fallback

  return (
    <span className="relative inline-flex h-12 w-12 shrink-0">
      <img
        src={shown}
        alt=""
        className="h-12 w-12 rounded-lg bg-black object-cover ring-1 ring-brand/55 shadow-[0_0_14px_rgba(251,202,55,0.28)]"
        onError={() => setFailed(true)}
      />
      <img
        src={TREND_SRC[trend]}
        alt=""
        title={TREND_LABEL[trend]}
        className="absolute right-0 bottom-0 z-10 h-3.5 w-3.5"
      />
      <span className="sr-only">{TREND_LABEL[trend]}</span>
    </span>
  )
}
