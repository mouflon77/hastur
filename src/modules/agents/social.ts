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
  opts?: { score?: boolean },
): Promise<{ saved: number; narratives: number }> {
  const safe = gateSafe(raw)
  if (!safe.length) return { saved: 0, narratives: 0 }
  const savedSignals = await upsertSignals(safe)
  if (!savedSignals.length) return { saved: 0, narratives: 0 }
  const { narratives } = await writeClustersFromSignals(savedSignals, opts)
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
      const cron = trigger === 'cron'
      const batch = await fetchNewsBatch(cron ? { light: true } : undefined)
      const { saved, narratives } = await ingestAndCluster(batch.signals, {
        score: !cron,
      })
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
        detail: {
          source: 'news_rss_plus_fallbacks',
          narratives,
          ...(batch.skipped ? { skipped: batch.skipped } : {}),
        },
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
      const cron = trigger === 'cron'
      const batch = await fetchYouTubeSignals(cron ? 8 : 25)
      const { saved, narratives } = await ingestAndCluster(batch.signals, {
        score: !cron,
      })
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
      const { saved, narratives } = await ingestAndCluster(batch.signals, {
        score: trigger !== 'cron',
      })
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

/** A few of the stalest live stories. Not the full board — that exceeds cron CPU. */
export async function runScoreAgent(
  trigger: AgentTrigger,
  opts?: { triggeredBy?: string | null },
): Promise<AgentRunResult> {
  return withAgentRun(
    'score',
    trigger,
    async () => {
      const { scoreActiveNarratives } = await import('#/modules/index/sentimentPass')
      const { rematchLiveNarratives } = await import('#/modules/index/upsert')
      const narratives = await scoreActiveNarratives(Date.now(), {
        limit: 6,
        embeds: 2,
        staleFirst: true,
      })
      const relinked = await rematchLiveNarratives().catch((err) => {
        console.error('[score] live rematch failed', err)
        return 0
      })
      return {
        ok: true,
        fetched: narratives,
        saved: narratives,
        narratives,
        detail: { limit: 6, embeds: 2, relinked },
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
      const r = await runChainPass(trigger === 'cron' ? { light: true } : undefined)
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
