import { runPulseRefreshAgents, runAgent } from '#/modules/agents'
import type { AgentRunResult } from '#/modules/agents/types'
import { runChainPass } from '#/modules/index/chainPass'

export type RefreshIndexResult = {
  signals: number
  launches: number
  narratives: number
  linked: number
  sources: {
    x: number
    news: number
    youtube: number
    pumpfun: number
    pons: number
  }
}

/**
 * Full or social-only index refresh via isolated agents.
 * `chain: false` skips pump.fun / Pons (Pulse Refresh path).
 */
export async function runRefreshIndex(opts?: {
  chain?: boolean
}): Promise<RefreshIndexResult> {
  const chain = opts?.chain !== false
  const agents = await runPulseRefreshAgents()

  let launches = 0
  let pumpfun = 0
  let pons = 0
  let linked = 0
  if (chain) {
    const r = await runChainPass()
    launches = r.launches
    pumpfun = r.pumpfun
    pons = r.pons
    linked = r.linked
  }

  const byAgent = Object.fromEntries(agents.map((a) => [a.agent, a])) as Record<
    string,
    AgentRunResult | undefined
  >

  return {
    signals: agents.reduce((n, a) => n + a.saved, 0),
    launches,
    narratives: agents.reduce((n, a) => n + a.narratives, 0),
    linked,
    sources: {
      x: byAgent.x?.fetched ?? 0,
      news: byAgent.news?.fetched ?? 0,
      youtube: byAgent.youtube?.fetched ?? 0,
      pumpfun,
      pons,
    },
  }
}

/** Cron helper — run a single named agent. */
export async function runNamedAgent(
  agent: 'news' | 'youtube' | 'x' | 'grok' | 'chain',
) {
  return runAgent(agent, 'cron')
}
