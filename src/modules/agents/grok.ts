import { getServerEnv } from '#/server/env.server'
import { replaceGrokStrategies } from '#/data/queries/agentRuns'
import { withAgentRun } from '#/modules/agents/run'
import {
  GROK_ENABLED,
  type AgentRunResult,
  type AgentTrigger,
} from '#/modules/agents/types'

const DISCOVERY_PROMPT = `You are a discovery layer for Hastur — an early meme/viral lore → memecoin radar.
Return ONLY valid JSON (no markdown) with this shape:
{
  "strategies": [
    { "name": "short_label", "query": "X API recent search query using operators", "theme": "one line", "exclusions": ["optional"] }
  ],
  "themes": ["theme1", "theme2"]
}

Rules for each query:
- English, original posts: include -is:retweet -is:reply lang:en when sensible
- Prefer meme, viral phrase, CT slang, crypto lore, internet culture — NOT news tragedy
- 6–10 strategies, diverse (phrases, slang, $tickers, hashtags)
- Keep each query under 200 characters
- Do NOT invent post IDs or fetch posts; only search strategies`

type GrokJson = {
  strategies?: Array<{
    name?: string
    query?: string
    theme?: string
    exclusions?: string[]
  }>
  themes?: string[]
}

/**
 * Grok discovery — invents X search strategies; does not fetch posts.
 * Requires XAI_API_KEY (console.x.ai).
 */
export async function runGrokDiscoveryAgent(
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  if (!GROK_ENABLED) {
    return {
      agent: 'grok',
      ok: false,
      fetched: 0,
      saved: 0,
      narratives: 0,
      durationMs: 0,
      error: 'Grok is off. Set GROK_ENABLED to turn it back on.',
    }
  }
  return withAgentRun(
    'grok',
    trigger,
    async (): Promise<Omit<AgentRunResult, 'agent' | 'durationMs'>> => {
      const key = await getServerEnv('XAI_API_KEY')
      if (!key) {
        return {
          ok: false,
          fetched: 0,
          saved: 0,
          narratives: 0,
          error: 'XAI_API_KEY missing',
        }
      }

      const modelOverride = await getServerEnv('XAI_MODEL')
      const models = modelOverride
        ? [modelOverride]
        : ['grok-4-latest', 'grok-3-mini', 'grok-3', 'grok-2-1212']

      let lastError = 'xAI: no model succeeded'
      let content = ''
      let usedModel = models[0]!

      for (const model of models) {
        usedModel = model
        const res = await fetch('https://api.x.ai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            temperature: 0.7,
            max_tokens: 1200,
            messages: [
              { role: 'system', content: DISCOVERY_PROMPT },
              {
                role: 'user',
                content:
                  'Produce fresh X search strategies for viral meme / CT lore right now (last ~36h culture).',
              },
            ],
          }),
          signal: AbortSignal.timeout(45000),
        })

        if (!res.ok) {
          const body = await res.text().catch(() => '')
          lastError = `xAI ${res.status} (${model}): ${body.slice(0, 220)}`
          continue
        }

        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>
        }
        content = json.choices?.[0]?.message?.content ?? ''
        if (content.trim()) break
        lastError = `xAI ${model}: empty content`
      }

      if (!content.trim()) {
        return {
          ok: false,
          fetched: 0,
          saved: 0,
          narratives: 0,
          error: lastError,
          detail: { model: usedModel },
        }
      }

      const parsed = parseGrokJson(content)
      const strategies = (parsed.strategies ?? [])
        .map((s) => ({
          name: String(s.name ?? 'strategy'),
          query: String(s.query ?? '').trim(),
          theme: s.theme ? String(s.theme) : null,
          exclusions: Array.isArray(s.exclusions)
            ? s.exclusions.map(String)
            : [],
        }))
        .filter((s) => s.query.length > 2)

      if (!strategies.length) {
        return {
          ok: false,
          fetched: 0,
          saved: 0,
          narratives: 0,
          error: 'Grok returned no usable strategies',
          detail: { model: usedModel, rawPreview: content.slice(0, 200) },
        }
      }

      const saved = await replaceGrokStrategies(strategies)
      return {
        ok: true,
        fetched: strategies.length,
        saved,
        narratives: 0,
        detail: {
          model: usedModel,
          themes: (parsed.themes ?? []).slice(0, 8).join(', '),
          sampleQueries: strategies
            .slice(0, 3)
            .map((s) => s.query)
            .join(' | '),
        },
      }
    },
    opts,
  )
}

function parseGrokJson(content: string): GrokJson {
  const trimmed = content.trim()
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = fence?.[1]?.trim() ?? trimmed
  try {
    return JSON.parse(raw) as GrokJson
  } catch {
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as GrokJson
      } catch {
        return {}
      }
    }
    return {}
  }
}
