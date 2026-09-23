import { getSupabase } from '#/data/server'
import {
  memoryListLaunches,
  memoryListNarrativesLite,
  memoryPatchNarrativeScores,
  memorySetNarrativeLaunches,
  memoryUpsertLaunches,
  memoryUpsertNarratives,
  memoryUpsertSignals,
  memoryClearNarratives,
  memoryNarrativeLaunchIds,
} from '#/data/memory'
import { enrichLaunchMetadata } from '#/modules/chain/enrich'
import { clusterSignals } from '#/modules/ingest/cluster'
import { matchLaunchesToNarrativeSmart } from '#/modules/index/match'
import { scoreNarrative } from '#/modules/index/score'
import type { Launch, Narrative, RawLaunch, RawSignal, Signal } from '#/data/types'

export async function upsertSignals(raw: RawSignal[]): Promise<Signal[]> {
  const sb = getSupabase()
  if (!sb) return memoryUpsertSignals(raw)

  const rows = raw.map((r) => ({
    source: r.source,
    source_id: r.source_id,
    body: r.body,
    url: r.url ?? null,
    entities: r.entities ?? [],
    engagement: Math.round(r.engagement ?? 0),
    occurred_at: r.occurred_at,
  }))

  const { data, error } = await sb
    .from('signals')
    .upsert(rows, { onConflict: 'source,source_id' })
    .select('*')

  if (error || !data) return memoryUpsertSignals(raw)

  const now = new Date().toISOString()
  const nowMs = Date.now()
  const WINDOW = 5 * 60_000
  const signalIds = (data as Signal[]).map((s) => s.id)

  // Prefer one sample per signal per 5m window (update in place if recent).
  const recentBySignal = new Map<string, { id: string; observed_at: string }>()
  if (signalIds.length) {
    const { data: recent } = await sb
      .from('signal_engagement_ticks')
      .select('id, signal_id, observed_at')
      .in('signal_id', signalIds)
      .gte('observed_at', new Date(nowMs - WINDOW).toISOString())
      .order('observed_at', { ascending: false })
    for (const row of recent ?? []) {
      const sid = row.signal_id as string
      if (!recentBySignal.has(sid)) {
        recentBySignal.set(sid, {
          id: row.id as string,
          observed_at: row.observed_at as string,
        })
      }
    }
  }

  const toInsert: Array<{
    signal_id: string
    engagement: number
    observed_at: string
  }> = []
  for (const s of data as Signal[]) {
    const engagement = Math.round(s.engagement ?? 0)
    const existing = recentBySignal.get(s.id)
    if (existing) {
      await sb
        .from('signal_engagement_ticks')
        .update({ engagement, observed_at: now })
        .eq('id', existing.id)
    } else {
      toInsert.push({ signal_id: s.id, engagement, observed_at: now })
    }
  }
  if (toInsert.length) {
    await sb.from('signal_engagement_ticks').insert(toInsert)
  }

  return data as Signal[]
}

export async function upsertLaunches(raw: RawLaunch[]): Promise<Launch[]> {
  const enriched = (await enrichLaunchMetadata(raw)) as RawLaunch[]
  const sb = getSupabase()
  if (!sb) return memoryUpsertLaunches(enriched)

  const rows = enriched.map((r) => ({
    venue: r.venue,
    chain: r.chain,
    address: r.address,
    name: r.name,
    symbol: r.symbol,
    uri: r.uri ?? null,
    lifecycle_stage: r.lifecycle_stage ?? 'launched',
    launched_at: r.launched_at,
  }))

  const { data, error } = await sb
    .from('launches')
    .upsert(rows, { onConflict: 'venue,address' })
    .select('*')

  if (error || !data) return memoryUpsertLaunches(enriched)
  return data as Launch[]
}

export async function listAllLaunches(): Promise<Launch[]> {
  const sb = getSupabase()
  if (!sb) return memoryListLaunches()
  const { data } = await sb.from('launches').select('*')
  const launches = (data as Launch[]) ?? []
  // Refresh stub names from DexScreener without another Alchemy call.
  const enriched = (await enrichLaunchMetadata(launches)) as Launch[]
  const byId = new Map(launches.map((l) => [l.id, l]))
  const changed = enriched.filter((e) => {
    const o = byId.get(e.id)
    return o && (o.name !== e.name || o.symbol !== e.symbol)
  })
  if (changed.length) {
    for (const row of changed) {
      await sb
        .from('launches')
        .update({ name: row.name, symbol: row.symbol })
        .eq('id', row.id)
    }
  }
  return enriched
}

export async function writeClustersFromSignals(
  signals: Signal[],
): Promise<{ narratives: number; linked: number }> {
  const launches = await listAllLaunches()
  const drafts = clusterSignals(signals)
  const sb = getSupabase()

  if (!sb) memoryClearNarratives()

  const payload: Array<{
    slug: string
    title: string
    thesis: string
    category: (typeof drafts)[0]['category']
    stage: ReturnType<typeof scoreNarrative>['stage']
    attention: number
    gap: number
    velocity: number
    lore_score: number
    lore_type: string
    coin_hook: string | null
    signalIds: string[]
    launchIds: string[]
  }> = []

  for (const d of drafts) {
    const bodies = signals
      .filter((s) => d.signalIds.includes(s.id))
      .map((s) => s.body)
    const matched = (
      await matchLaunchesToNarrativeSmart(launches, {
        title: d.title,
        thesis: d.thesis,
        coinHook: d.coinHook,
        entities: d.entities,
        bodies,
      })
    ).map((m) => m.launch)
    const scored = scoreNarrative(d, matched)
    payload.push({
      slug: d.slug,
      title: d.title,
      thesis: d.thesis,
      category: d.category,
      stage: scored.stage,
      attention: scored.attention,
      gap: scored.gap,
      velocity: scored.velocity,
      lore_score: d.loreScore,
      lore_type: d.loreType,
      coin_hook: d.coinHook,
      signalIds: d.signalIds,
      launchIds: matched.map((m) => m.id),
    })
  }

  if (!sb) {
    memoryUpsertNarratives(payload)
    const linked = await relinkLaunchesToNarratives()
    return { narratives: payload.length, linked }
  }

  for (const p of payload) {
    const { data: narrative, error } = await sb
      .from('narratives')
      .upsert(
        {
          slug: p.slug,
          title: p.title,
          thesis: p.thesis,
          category: p.category,
          stage: p.stage,
          attention: p.attention,
          gap: p.gap,
          velocity: p.velocity,
          lore_score: p.lore_score ?? 0,
          lore_type: p.lore_type ?? null,
          coin_hook: p.coin_hook ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'slug' },
      )
      .select('*')
      .single()

    if (error || !narrative) continue

    if (p.signalIds.length) {
      await sb.from('narrative_signals').upsert(
        p.signalIds.map((signal_id) => ({
          narrative_id: narrative.id,
          signal_id,
        })),
        { onConflict: 'narrative_id,signal_id' },
      )
    }

    // Preserve pinned links when re-clustering; auto links come from relink after
    await sb
      .from('narrative_launches')
      .delete()
      .eq('narrative_id', narrative.id)
      .eq('pinned', false)
    if (p.launchIds.length) {
      const { data: pinnedRows } = await sb
        .from('narrative_launches')
        .select('launch_id')
        .eq('narrative_id', narrative.id)
        .eq('pinned', true)
      const pinnedIds = new Set(
        (pinnedRows ?? []).map((r) => r.launch_id as string),
      )
      await sb.from('narrative_launches').upsert(
        p.launchIds
          .filter((launch_id) => !pinnedIds.has(launch_id))
          .map((launch_id) => ({
            narrative_id: narrative.id,
            launch_id,
            pinned: false,
          })),
        { onConflict: 'narrative_id,launch_id' },
      )
    }
  }

  const linked = await relinkLaunchesToNarratives()
  return { narratives: payload.length, linked }
}

/**
 * Rematch every indexed narrative against all launches.
 * Ensures newly ingested Creates attach to existing lore.
 */
export async function relinkLaunchesToNarratives(): Promise<number> {
  const launches = await listAllLaunches()
  const sb = getSupabase()
  let linked = 0

  if (!sb) {
    const narratives = memoryListNarrativesLite()
    for (const n of narratives) {
      const matched = await matchLaunchesToNarrativeSmart(launches, {
        title: n.title,
        thesis: n.thesis,
        coinHook: n.coin_hook,
        entities: n.entities,
        bodies: n.bodies,
      })
      const ids = matched.map((m) => m.launch.id)
      memorySetNarrativeLaunches(n.id, ids, { preservePinned: true })
      const allLinked = memoryNarrativeLaunchIds(n.id)
      const linkedLaunches = launches.filter((l) =>
        allLinked.some((x) => x.launch_id === l.id),
      )
      const scored = scoreNarrative(
        {
          slug: n.slug,
          title: n.title,
          thesis: n.thesis,
          category: 'social',
          stage: 'forming',
          attention: 50,
          velocity: 40,
          signalIds: [],
          entities: n.entities,
          loreScore: 50,
          loreType: 'other',
          coinHook: n.coin_hook,
          loreReasons: [],
        },
        linkedLaunches,
      )
      memoryPatchNarrativeScores(n.id, { gap: scored.gap })
      if (allLinked.length) linked += 1
    }
    return linked
  }

  const { data: narratives } = await sb
    .from('narratives')
    .select('id, slug, title, thesis, coin_hook, attention, velocity, stage')
  if (!narratives?.length) return 0

  for (const n of narratives as Array<
    Pick<
      Narrative,
      | 'id'
      | 'slug'
      | 'title'
      | 'thesis'
      | 'coin_hook'
      | 'attention'
      | 'velocity'
      | 'stage'
    >
  >) {
    const { data: nSignals } = await sb
      .from('narrative_signals')
      .select('signal_id')
      .eq('narrative_id', n.id)
    const signalIds = (nSignals ?? []).map((x) => x.signal_id)
    let entities: string[] = []
    let bodies: string[] = []
    if (signalIds.length) {
      const { data: signals } = await sb
        .from('signals')
        .select('body, entities')
        .in('id', signalIds)
      entities = [
        ...new Set((signals ?? []).flatMap((s) => (s.entities as string[]) ?? [])),
      ]
      bodies = (signals ?? []).map((s) => s.body as string)
    }

    const matched = await matchLaunchesToNarrativeSmart(launches, {
      title: n.title,
      thesis: n.thesis,
      coinHook: n.coin_hook,
      entities,
      bodies,
    })

    // Keep operator-pinned links; replace auto matches only
    await sb
      .from('narrative_launches')
      .delete()
      .eq('narrative_id', n.id)
      .eq('pinned', false)

    const { data: pinnedRows } = await sb
      .from('narrative_launches')
      .select('launch_id')
      .eq('narrative_id', n.id)
      .eq('pinned', true)
    const pinnedIds = new Set((pinnedRows ?? []).map((r) => r.launch_id as string))

    const autoRows = matched
      .filter((m) => !pinnedIds.has(m.launch.id))
      .map((m) => ({
        narrative_id: n.id,
        launch_id: m.launch.id,
        pinned: false,
      }))
    if (autoRows.length) {
      await sb.from('narrative_launches').upsert(autoRows, {
        onConflict: 'narrative_id,launch_id',
      })
    }
    if (matched.length || pinnedIds.size) linked += 1

    const linkedForScore = [
      ...matched.map((m) => m.launch),
      ...launches.filter((l) => pinnedIds.has(l.id)),
    ]
    const seen = new Set<string>()
    const uniqueLinked = linkedForScore.filter((l) => {
      if (seen.has(l.id)) return false
      seen.add(l.id)
      return true
    })

    const scored = scoreNarrative(
      {
        slug: n.slug,
        title: n.title,
        thesis: n.thesis,
        category: 'social',
        stage: n.stage,
        attention: n.attention,
        velocity: n.velocity,
        signalIds: [],
        entities,
        loreScore: 50,
        loreType: 'other',
        coinHook: n.coin_hook ?? null,
        loreReasons: [],
      },
      uniqueLinked,
    )
    await sb
      .from('narratives')
      .update({ gap: scored.gap, updated_at: new Date().toISOString() })
      .eq('id', n.id)
  }

  return linked
}
