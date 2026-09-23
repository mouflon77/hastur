import { liveSaturation } from '#/modules/index/match'
import type { Launch, NarrativeStage } from '#/data/types'
import type { ClusterDraft } from '#/modules/ingest/cluster'

/**
 * Attention — mindshare / buzz volume (0–100).
 *   ~ w1·social volume + w2·unique creators + w3·mention volume (normalized).
 *
 * Gap — Attention − Market Score.
 *   Market Score = on-chain saturation (mcap / live launches).
 *   High gap = buzz ahead of valuation (early setup).
 *
 * Velocity — ΔAttention / Δt (momentum of the buzz).
 */
export function scoreNarrative(
  draft: ClusterDraft,
  matched: Launch[],
): { attention: number; gap: number; velocity: number; stage: NarrativeStage } {
  const attention = clamp(draft.attention)
  const velocity = clamp(draft.velocity)

  // Market score from live (non-dust) launch presence / saturation.
  const marketScore = clamp(liveSaturation(matched))
  // Dust matches don't fill market score — keep gap honest.
  const gap = clamp(
    Math.round(
      attention -
        marketScore * 0.7 +
        (matched.some((m) => m.lifecycle_stage === 'dust') ? 8 : 0),
    ),
  )

  const stage: NarrativeStage =
    velocity >= 70 ? 'accelerating' : velocity >= 40 ? 'forming' : 'early'

  return { attention, gap, velocity, stage }
}

function clamp(n: number) {
  return Math.min(100, Math.max(0, Math.round(n)))
}
