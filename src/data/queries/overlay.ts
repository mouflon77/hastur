import { getSupabase } from '#/data/server'
import {
  memoryEngagementTicksForSignals,
  memoryLaunchById,
  memorySignalsForNarrative,
  memoryTicksForLaunch,
} from '#/data/memory'
import {
  buildNarrativeOverlay,
  type NarrativeOverlay,
} from '#/modules/index/overlay'
import type { Launch, Signal } from '#/data/types'

export async function getNarrativeOverlay(
  narrativeId: string,
  launchId?: string | null,
): Promise<NarrativeOverlay> {
  const sb = getSupabase()

  if (!sb) {
    const signals = memorySignalsForNarrative(narrativeId)
    const launch = launchId ? memoryLaunchById(launchId) : null
    const ticks = launch ? memoryTicksForLaunch(launch.id) : []
    const engagementTicks = memoryEngagementTicksForSignals(
      signals.map((s) => s.id),
    ).map((t) => ({
      t: new Date(t.observed_at).getTime(),
      engagement: t.engagement,
      signalId: t.signal_id,
    }))
    return buildNarrativeOverlay({
      signals,
      launch,
      ticks: ticks.map((t) => ({
        price_usd: t.price_usd,
        observed_at: t.observed_at,
      })),
      engagementTicks,
    })
  }

  const { data: nSignals } = await sb
    .from('narrative_signals')
    .select('signal_id')
    .eq('narrative_id', narrativeId)

  const signalIds = (nSignals ?? []).map((x) => x.signal_id)
  let signals: Signal[] = []
  if (signalIds.length) {
    const { data } = await sb.from('signals').select('*').in('id', signalIds)
    signals = (data as Signal[]) ?? []
  }

  let launch: Launch | null = null
  if (launchId) {
    const { data } = await sb
      .from('launches')
      .select('*')
      .eq('id', launchId)
      .maybeSingle()
    launch = (data as Launch) ?? null
  } else {
    const { data: links } = await sb
      .from('narrative_launches')
      .select('launch_id')
      .eq('narrative_id', narrativeId)
      .limit(1)
    const lid = links?.[0]?.launch_id
    if (lid) {
      const { data } = await sb
        .from('launches')
        .select('*')
        .eq('id', lid)
        .maybeSingle()
      launch = (data as Launch) ?? null
    }
  }

  let ticks: Array<{ price_usd: number; observed_at: string }> = []
  if (launch) {
    const { data } = await sb
      .from('launch_ticks')
      .select('price_usd, observed_at')
      .eq('launch_id', launch.id)
      .order('observed_at', { ascending: true })
      .limit(500)
    ticks = (data as Array<{ price_usd: number; observed_at: string }>) ?? []
  }

  let engagementTicks: Array<{ t: number; engagement: number }> = []
  if (signalIds.length) {
    const { data } = await sb
      .from('signal_engagement_ticks')
      .select('signal_id, engagement, observed_at')
      .in('signal_id', signalIds)
      .order('observed_at', { ascending: true })
      .limit(1000)
    engagementTicks = (data ?? []).map((t) => ({
      t: new Date(t.observed_at as string).getTime(),
      engagement: Number(t.engagement) || 0,
      signalId: t.signal_id as string,
    }))
  }

  return buildNarrativeOverlay({ signals, launch, ticks, engagementTicks })
}
