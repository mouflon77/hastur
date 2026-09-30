import { nowIso } from '#/data/db'
import { recordAgentRun } from '#/data/queries/agentRuns'
import type {
  AgentId,
  AgentRunResult,
  AgentTrigger,
} from '#/modules/agents/types'

/** Time an agent body, persist activity log, never throw to callers. */
export async function withAgentRun(
  agent: AgentId,
  trigger: AgentTrigger,
  fn: () => Promise<Omit<AgentRunResult, 'agent' | 'durationMs'>>,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  const startedAt = nowIso()
  const t0 = Date.now()
  try {
    const partial = await fn()
    const result: AgentRunResult = {
      agent,
      durationMs: Date.now() - t0,
      ...partial,
    }
    await recordAgentRun({
      agent,
      trigger,
      result,
      triggeredBy: opts?.triggeredBy,
      startedAt,
    }).catch((e) => console.error('[agent] log failed', agent, e))
    return result
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    const result: AgentRunResult = {
      agent,
      ok: false,
      fetched: 0,
      saved: 0,
      narratives: 0,
      durationMs: Date.now() - t0,
      error: message.slice(0, 500),
    }
    await recordAgentRun({
      agent,
      trigger,
      result,
      triggeredBy: opts?.triggeredBy,
      startedAt,
    }).catch((err) => console.error('[agent] log failed', agent, err))
    return result
  }
}
