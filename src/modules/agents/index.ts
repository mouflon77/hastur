import type { AgentId, AgentRunResult, AgentTrigger } from '#/modules/agents/types'
import {
  runChainAgent,
  runNewsAgent,
  runRedditAgent,
  runScoreAgent,
  runXAgent,
  runYouTubeAgent,
} from '#/modules/agents/social'
import { runGrokDiscoveryAgent } from '#/modules/agents/grok'

export async function runAgent(
  agent: AgentId,
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  switch (agent) {
    case 'news':
      return runNewsAgent(trigger, opts)
    case 'reddit':
      return runRedditAgent(trigger, opts)
    case 'youtube':
      return runYouTubeAgent(trigger, opts)
    case 'x':
      return runXAgent(trigger, opts)
    case 'grok':
      return runGrokDiscoveryAgent(trigger, opts)
    case 'chain':
      return runChainAgent(trigger, opts)
    case 'score':
      return runScoreAgent(trigger, opts)
    case 'match':
      return {
        agent: 'match',
        ok: false,
        fetched: 0,
        saved: 0,
        narratives: 0,
        durationMs: 0,
        error: 'match is activity-only (not a runnable agent)',
      }
    default: {
      const _exhaustive: never = agent
      return {
        agent: _exhaustive,
        ok: false,
        fetched: 0,
        saved: 0,
        narratives: 0,
        durationMs: 0,
        error: `Unknown agent: ${String(agent)}`,
      }
    }
  }
}

/** Pulse Refresh — news then reddit then youtube (X is 1 search / hour via cron).
 * Sequential so one request does not stack ingests on the CPU limit. */
export async function runPulseRefreshAgents(): Promise<AgentRunResult[]> {
  const news = await runAgent('news', 'pulse_refresh')
  const reddit = await runAgent('reddit', 'pulse_refresh')
  const youtube = await runAgent('youtube', 'pulse_refresh')
  return [news, reddit, youtube]
}
