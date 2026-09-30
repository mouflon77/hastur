import {
  evaluateLore,
  loreTypeLabel,
  type LoreType,
} from '#/modules/index/lore'
import type { Category, NarrativeStage, RawSignal, Signal } from '#/data/types'

export type ClusterDraft = {
  slug: string
  title: string
  thesis: string
  category: Category
  stage: NarrativeStage
  attention: number
  velocity: number
  signalIds: string[]
  entities: string[]
  loreScore: number
  loreType: LoreType
  coinHook: string | null
  loreReasons: string[]
}

function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
}

function categoryFor(signals: Array<RawSignal | Signal>): Category {
  const sources = signals.map((s) => s.source)
  if (sources.every((s) => s === 'sports') || sources.includes('sports')) {
    if (sources.filter((s) => s === 'sports').length >= sources.length / 2) {
      return 'sports'
    }
  }
  if (
    sources.includes('news') &&
    !sources.includes('x') &&
    !sources.includes('youtube')
  ) {
    return 'news'
  }
  return 'social'
}

function pickTitle(body: string) {
  const clean = body.replace(/\s+/g, ' ').trim()
  if (clean.length <= 72) return clean
  return `${clean.slice(0, 69)}…`
}

/** Keyword/entity clustering + safety / lore-worth gate. */
export function clusterSignals(signals: Signal[]): ClusterDraft[] {
  const buckets = new Map<string, Signal[]>()

  for (const s of signals) {
    // Per-signal safety screen before clustering
    const pre = evaluateLore({
      title: '',
      body: s.body,
      entities: s.entities,
      engagement: s.engagement,
      source: s.source,
    })
    if (!pre.safe) continue

    // Prefer per-post identity for high-engagement clips so rows don't collapse.
    const key =
      s.entities.find((e) => e.length > 2 && e === e.toUpperCase()) ||
      s.entities.find((e) => e.length > 4 && !isLaneTag(e)) ||
      s.body.split(/\s+/).slice(0, 3).join(' ').toLowerCase()
    const k = key.toLowerCase()
    const list = buckets.get(k) ?? []
    list.push(s)
    buckets.set(k, list)
  }

  const drafts: ClusterDraft[] = []
  for (const [key, group] of buckets) {
    if (group.length === 0) continue
    const top = [...group].sort((a, b) => b.engagement - a.engagement)[0]
    const engagement = group.reduce((n, s) => n + s.engagement, 0)
    const entities = [...new Set(group.flatMap((s) => s.entities))].slice(0, 20)
    const title = pickTitle(top.body)

    const lore = evaluateLore({
      title,
      body: group.map((s) => s.body).join(' · '),
      entities,
      engagement,
      source: top.source,
      signalCount: group.length,
    })

    // Never surface unsafe lore. Early narratives must clear worth + coin hook.
    if (!lore.safe) continue
    if (!lore.worthFollowing) continue

    const attention = Math.min(
      100,
      Math.round(
        24 +
          Math.log10(engagement + 10) * 18 +
          group.length * 3 +
          lore.loreScore * 0.22,
      ),
    )
    const velocity = Math.min(
      100,
      Math.round(
        group.filter(
          (s) => Date.now() - new Date(s.occurred_at).getTime() < 6 * 3600_000,
        ).length *
          16 +
          attention / 3 +
          (lore.loreScore >= 70 ? 8 : 0),
      ),
    )
    const stage: NarrativeStage =
      velocity >= 70 ? 'accelerating' : velocity >= 40 ? 'forming' : 'early'

    const sources = [...new Set(group.map((s) => s.source))]
    const sourceLabel =
      sources.length === 1
        ? sources[0] === 'youtube'
          ? 'YouTube'
          : sources[0] === 'x'
            ? 'X'
            : sources[0] === 'news'
              ? 'News'
              : sources[0]
        : sources.join(', ')
    const hookLine = lore.coinHook
      ? ` Coinable hook: “${lore.coinHook}”.`
      : ''
    const thesis =
      group.length === 1 && (top.source === 'x' || top.source === 'youtube')
        ? `Trending on ${sourceLabel}.${hookLine}`
        : `${loreTypeLabel(lore.loreType)} forming across ${sourceLabel}.${hookLine} If other trenchers see this next, the ask is whether the same opportunity is obvious.`

    drafts.push({
      slug: slugify(lore.coinHook || key) || slugify(top.body) || `story-${top.id.slice(0, 8)}`,
      title,
      thesis,
      category: categoryFor(group),
      stage,
      attention,
      velocity,
      signalIds: group.map((s) => s.id),
      entities,
      loreScore: lore.loreScore,
      loreType: lore.loreType,
      coinHook: lore.coinHook,
      loreReasons: lore.reasons.slice(0, 4),
    })
  }

  return drafts
    .sort((a, b) => {
      // Prefer live social lore over headline fill.
      const aSocial = a.category === 'social' ? 1 : 0
      const bSocial = b.category === 'social' ? 1 : 0
      if (aSocial !== bSocial) return bSocial - aSocial
      return b.loreScore - a.loreScore || b.attention - a.attention
    })
    .slice(0, 36)
}

function isLaneTag(e: string) {
  return /^(viral-rise|discover|search)$/i.test(e)
}
