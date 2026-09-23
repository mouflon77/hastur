import { getSupabase } from '#/data/server'
import {
  memoryListLaunches,
  memoryNarrativeLaunchIds,
  memoryPinNarrativeLaunch,
  memoryUnpinNarrativeLaunch,
} from '#/data/memory'
import { getPulseBoard } from '#/data/queries/pulse'
import { hydrateMatchContext, getMatchBrain } from '#/data/queries/match'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import {
  contextFromBrain,
  matchLaunchesToNarrativeSmart,
} from '#/modules/index/match'
import type { Launch, NarrativeCard } from '#/data/types'

export type NarrativeCoinHit = {
  launchId: string
  symbol: string
  name: string
  venue: string
  address: string
  chain: string
  score: number
  reasons: string[]
  linked: boolean
  pinned: boolean
}

/** Broader coin search for one Pulse narrative (near-misses included). */
export async function searchNarrativeCoins(
  narrativeId: string,
): Promise<{
  narrativeId: string
  title: string
  hits: NarrativeCoinHit[]
}> {
  await hydrateMatchContext()
  const brain = await getMatchBrain()

  const pulse = await getPulseBoard()
  const narrative = pulse.find((n) => n.id === narrativeId)
  if (!narrative) throw new Error('Narrative not found')

  const sb = getSupabase()
  const launches = sb
    ? ((
        await sb
          .from('launches')
          .select('*')
          .order('launched_at', { ascending: false })
          .limit(200)
      ).data as Launch[] | null) ?? []
    : memoryListLaunches()

  const real = launches.filter((l) => !isDemoLaunch(l))
  const linkedIds = new Set(narrative.launches.map((l) => l.id))
  const pinnedIds = new Set(
    narrative.launches.filter((l) => l.pinned).map((l) => l.id),
  )

  const matches = await matchLaunchesToNarrativeSmart(
    real,
    {
      title: narrative.title,
      thesis: narrative.thesis,
      coinHook: narrative.coin_hook,
      entities: [],
      bodies: [narrative.thesis],
    },
    {
      minScore: 1,
      limit: 24,
      ctx: contextFromBrain(brain),
    },
  )

  return {
    narrativeId,
    title: narrative.title,
    hits: matches.map((m) => ({
      launchId: m.launch.id,
      symbol: m.launch.symbol,
      name: m.launch.name,
      venue: m.launch.venue,
      address: m.launch.address,
      chain: m.launch.chain,
      score: m.score,
      reasons: m.reasons,
      linked: linkedIds.has(m.launch.id),
      pinned: pinnedIds.has(m.launch.id),
    })),
  }
}

/** Pin a launch onto a narrative (survives auto rematch). */
export async function attachNarrativeLaunch(
  narrativeId: string,
  launchId: string,
): Promise<NarrativeCard> {
  const sb = getSupabase()
  if (!sb) {
    memoryPinNarrativeLaunch(narrativeId, launchId, true)
    const pulse = await getPulseBoard()
    const n = pulse.find((x) => x.id === narrativeId)
    if (!n) throw new Error('Narrative not found')
    return n
  }

  let { error } = await sb.from('narrative_launches').upsert(
    {
      narrative_id: narrativeId,
      launch_id: launchId,
      pinned: true,
    },
    { onConflict: 'narrative_id,launch_id' },
  )

  // Migration 0007 may not be applied yet — fall back without pinned
  if (error && /pinned/i.test(error.message)) {
    const retry = await sb.from('narrative_launches').upsert(
      {
        narrative_id: narrativeId,
        launch_id: launchId,
      },
      { onConflict: 'narrative_id,launch_id' },
    )
    error = retry.error
  } else if (!error) {
    await sb
      .from('narrative_launches')
      .update({ pinned: true })
      .eq('narrative_id', narrativeId)
      .eq('launch_id', launchId)
  }

  if (error) throw new Error(error.message)

  const pulse = await getPulseBoard()
  const n = pulse.find((x) => x.id === narrativeId)
  if (!n) throw new Error('Narrative not found')
  return n
}

/** Remove a launch link from a narrative. */
export async function detachNarrativeLaunch(
  narrativeId: string,
  launchId: string,
): Promise<NarrativeCard> {
  const sb = getSupabase()
  if (!sb) {
    memoryUnpinNarrativeLaunch(narrativeId, launchId)
    const pulse = await getPulseBoard()
    const n = pulse.find((x) => x.id === narrativeId)
    if (!n) throw new Error('Narrative not found')
    return n
  }

  const { error } = await sb
    .from('narrative_launches')
    .delete()
    .eq('narrative_id', narrativeId)
    .eq('launch_id', launchId)
  if (error) throw new Error(error.message)

  const pulse = await getPulseBoard()
  const n = pulse.find((x) => x.id === narrativeId)
  if (!n) throw new Error('Narrative not found')
  return n
}

/** Resolve CA/symbol and pin onto narrative. */
export async function attachNarrativeLaunchByQuery(
  narrativeId: string,
  query: string,
  launchId?: string,
): Promise<
  | { status: 'pinned'; narrative: NarrativeCard }
  | { status: 'ambiguous'; candidates: import('#/data/queries/resolveLaunch').ResolvedLaunch[] }
> {
  const { resolveForPin } = await import('#/data/queries/resolveLaunch')

  if (launchId) {
    const narrative = await attachNarrativeLaunch(narrativeId, launchId)
    return { status: 'pinned', narrative }
  }

  const { kind, candidates } = await resolveForPin(query)
  if (!kind) {
    throw new Error('Paste a full CA (Solana or 0x…) or a $TICKER')
  }
  if (!candidates.length) {
    throw new Error(
      kind === 'symbol'
        ? `No indexed coin for $${query.replace(/^\$/, '').toUpperCase()} — paste the CA instead`
        : 'CA not found on DexScreener / index — check the address',
    )
  }
  if (candidates.length > 1) {
    return { status: 'ambiguous', candidates }
  }

  const narrative = await attachNarrativeLaunch(narrativeId, candidates[0]!.id)
  return { status: 'pinned', narrative }
}

export async function getNarrativeLinks(narrativeId: string) {
  const sb = getSupabase()
  if (!sb) return memoryNarrativeLaunchIds(narrativeId)
  const { data } = await sb
    .from('narrative_launches')
    .select('launch_id, pinned')
    .eq('narrative_id', narrativeId)
  return (data ?? []).map((r) => ({
    launch_id: r.launch_id as string,
    pinned: Boolean(r.pinned),
  }))
}
