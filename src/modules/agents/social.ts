import { evaluateLore } from '#/modules/index/lore'
import {
  upsertSignals,
  writeClustersFromSignals,
} from '#/modules/index/upsert'
import { withAgentRun } from '#/modules/agents/run'
import type { AgentRunResult, AgentTrigger } from '#/modules/agents/types'
import type { RawSignal } from '#/data/types'

function gateSafe(raw: RawSignal[]): RawSignal[] {
  return raw.filter((s) =>
    evaluateLore({
      title: '',
      body: s.body,
      entities: s.entities,
      engagement: s.engagement,
      source: s.source,
    }).safe,
  )
}

export async function ingestAndCluster(
  raw: RawSignal[],
): Promise<{ saved: number; narratives: number }> {
  const safe = gateSafe(raw)
  if (!safe.length) return { saved: 0, narratives: 0 }
  const savedSignals = await upsertSignals(safe)
  if (!savedSignals.length) return { saved: 0, narratives: 0 }
  const { narratives } = await writeClustersFromSignals(savedSignals)
  return { saved: savedSignals.length, narratives }
}

export async function runNewsAgent(
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  return withAgentRun(
    'news',
    trigger,
    async () => {
      const { fetchNewsBatch } = await import('#/modules/ingest/news')
      const batch = await fetchNewsBatch()
      const { saved, narratives } = await ingestAndCluster(batch.signals)
      return {
        ok: batch.signals.length > 0,
        fetched: batch.signals.length,
        saved,
        narratives,
        error:
          batch.error ??
          (batch.signals.length === 0
            ? 'News feeds returned 0 items'
            : narratives === 0
              ? 'Fetched headlines but lore gate produced 0 narratives'
              : undefined),
        detail: { source: 'news_rss_plus_fallbacks', narratives },
      }
    },
    opts,
  )
}

export async function runYouTubeAgent(
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  return withAgentRun(
    'youtube',
    trigger,
    async () => {
      const { fetchYouTubeSignals } = await import('#/modules/ingest/youtube')
      const batch = await fetchYouTubeSignals()
      const { saved, narratives } = await ingestAndCluster(batch.signals)
      const error =
        batch.error ??
        (batch.signals.length === 0
          ? 'YouTube returned 0 items'
          : narratives === 0
            ? 'Fetched videos but lore gate produced 0 narratives'
            : undefined)
      return {
        ok: batch.signals.length > 0,
        fetched: batch.signals.length,
        saved,
        narratives,
        error,
        detail: {
          source: 'youtube_most_popular',
          keyPresent: batch.keyPresent,
          narratives,
        },
      }
    },
    opts,
  )
}

export async function runXAgent(
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  return withAgentRun(
    'x',
    trigger,
    async (): Promise<Omit<AgentRunResult, 'agent' | 'durationMs'>> => {
      const { fetchXSignals } = await import('#/modules/ingest/x')
      // Always respect 1 search / hour — including Settings "Run now".
      const batch = await fetchXSignals({ force: false })
      if (batch.skipped) {
        return {
          ok: true,
          fetched: 0,
          saved: 0,
          narratives: 0,
          error: batch.error,
          detail: {
            source: 'x_recent_search',
            keyPresent: batch.keyPresent ?? false,
            skipped: true,
            apiCalls: 0,
            cooldown: '1h',
          },
        }
      }
      const { saved, narratives } = await ingestAndCluster(batch.signals)
      const error =
        batch.error ??
        (batch.signals.length === 0
          ? 'X search returned 0 tweets'
          : narratives === 0
            ? 'Fetched tweets but lore gate produced 0 narratives'
            : undefined)
      return {
        ok: batch.signals.length > 0,
        fetched: batch.signals.length,
        saved,
        narratives,
        error,
        detail: {
          source: 'x_recent_search',
          keyPresent: batch.keyPresent ?? false,
          narratives,
          apiCalls: batch.apiCalls ?? 1,
        },
      }
    },
    opts,
  )
}

export async function runChainAgent(
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  return withAgentRun(
    'chain',
    trigger,
    async () => {
      const { runChainPass } = await import('#/modules/index/chainPass')
      const r = await runChainPass()
      const fetched = r.pumpfun + r.pons
      return {
        ok: fetched > 0 || r.ticked > 0 || r.linked > 0,
        fetched,
        saved: r.launches,
        narratives: r.linked,
        error:
          fetched === 0 && r.ticked === 0
            ? 'Chain pass fetched 0 launches (pump.fun / Pons empty or failed)'
            : undefined,
        detail: {
          pumpfun: r.pumpfun,
          pons: r.pons,
          graduated: r.graduated,
          ticked: r.ticked,
          dusted: r.dusted,
          linked: r.linked,
        },
      }
    },
    opts,
  )
}
