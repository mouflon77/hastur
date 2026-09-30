import { recordAgentRun } from '#/data/queries/agentRuns'
import { addMatchExample } from '#/data/queries/match'
import { nowIso } from '#/data/db'
import type { NarrativeCard } from '#/data/types'

/**
 * After an admin manually pins a coin to lore:
 * 1) activity log row (agent=match)
 * 2) good match_example so the brain learns the pairing
 */
export async function recordManualMatchLearn(input: {
  narrative: NarrativeCard
  launchId: string
  triggeredBy?: string | null
}): Promise<void> {
  const launch =
    input.narrative.launches.find((l) => l.id === input.launchId) ?? null
  const startedAt = nowIso()
  const loreText = [input.narrative.title, input.narrative.thesis]
    .filter(Boolean)
    .join('\n')
    .trim()
  const symbol = launch?.symbol ?? 'UNKNOWN'
  const name = launch?.name ?? ''
  const address = launch?.address ?? null

  try {
    await addMatchExample({
      label: 'good',
      lore_text: loreText || input.narrative.title,
      coin_symbol: symbol,
      coin_name: name,
      coin_address: address,
      understanding: `Manual pin: $${symbol} belongs with “${input.narrative.title.slice(0, 80)}”`,
      note: 'auto from Pulse manual match',
    })
  } catch (e) {
    console.error('[match] learn from manual pin failed', e)
  }

  try {
    await recordAgentRun({
      agent: 'match',
      trigger: 'manual',
      triggeredBy: input.triggeredBy ?? null,
      startedAt,
      result: {
        agent: 'match',
        ok: true,
        fetched: 0,
        saved: 1,
        narratives: 1,
        durationMs: Math.max(0, Date.now() - new Date(startedAt).getTime()),
        detail: {
          narrative_id: input.narrative.id,
          narrative: input.narrative.title.slice(0, 120),
          launch_id: input.launchId,
          symbol,
          address: address?.slice(0, 48) ?? null,
          learned: true,
        },
      },
    })
  } catch (e) {
    console.error('[match] activity log failed', e)
  }
}
