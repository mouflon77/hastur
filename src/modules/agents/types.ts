export type AgentId =
  | 'news'
  | 'reddit'
  | 'youtube'
  | 'x'
  | 'grok'
  | 'chain'
  | 'score'
  | 'match'

/**
 * Grok invents X search strategies. Off until we decide what it is for.
 * Set this to true to let the posts cron and Settings → Run now call xAI again.
 */
export const GROK_ENABLED = false
export type AgentTrigger = 'cron' | 'manual' | 'pulse_refresh'

export type AgentRunResult = {
  agent: AgentId
  ok: boolean
  fetched: number
  saved: number
  narratives: number
  durationMs: number
  error?: string
  detail?: Record<string, string | number | boolean | null>
}

export type AgentRunRow = {
  id: string
  agent: AgentId
  trigger: AgentTrigger
  started_at: string
  finished_at: string | null
  ok: boolean
  fetched: number
  saved: number
  narratives: number
  duration_ms: number
  error: string | null
  detail: Record<string, string | number | boolean | null>
  triggered_by: string | null
}

export type GrokStrategy = {
  id: string
  name: string
  query: string
  theme: string | null
  exclusions: string[]
  active: boolean
  created_at: string
}
