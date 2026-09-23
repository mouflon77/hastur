import { getSupabase } from '#/data/server'
import {
  memoryGetSettings,
  memoryListFeed,
  memoryListLaunches,
  memoryListPulse,
  memoryUpdateSettings,
} from '#/data/memory'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import type {
  CoinRow,
  FeedItem,
  Launch,
  LifecycleSettings,
  NarrativeCard,
} from '#/data/types'

function stripDemoLaunches(launches: Launch[]): Launch[] {
  const live = launches.filter((l) => !isDemoLaunch(l))
  // If Alchemy is live we never show demos; if only demos exist, show nothing.
  if (process.env.ALCHEMY_API_KEY) return live
  return live.length ? live : launches
}

export async function getPulseBoard(): Promise<NarrativeCard[]> {
  const sb = getSupabase()
  if (!sb) {
    return memoryListPulse().map((n) => ({
      ...n,
      launches: stripDemoLaunches(n.launches),
    }))
  }

  const { data: narratives, error } = await sb
    .from('narratives')
    .select('*')
    .order('lore_score', { ascending: false })
    .order('attention', { ascending: false })
    .limit(40)

  if (error || !narratives) return []

  const ids = narratives.map((n) => n.id)
  if (ids.length === 0) return []

  const { data: nSignals } = await sb
    .from('narrative_signals')
    .select('narrative_id, signal_id')
    .in('narrative_id', ids)

  let linkRows: Array<{
    narrative_id: string
    launch_id: string
    pinned?: boolean
  }> = []
  {
    const withPinned = await sb
      .from('narrative_launches')
      .select('narrative_id, launch_id, pinned')
      .in('narrative_id', ids)
    if (withPinned.error && /pinned/i.test(withPinned.error.message)) {
      const fallback = await sb
        .from('narrative_launches')
        .select('narrative_id, launch_id')
        .in('narrative_id', ids)
      linkRows = fallback.data ?? []
    } else {
      linkRows = withPinned.data ?? []
    }
  }

  const signalIds = [...new Set((nSignals ?? []).map((x) => x.signal_id))]
  const launchIds = [...new Set(linkRows.map((x) => x.launch_id))]

  const [{ data: signals }, { data: launches }] = await Promise.all([
    signalIds.length
      ? sb.from('signals').select('id, source, source_id').in('id', signalIds)
      : Promise.resolve({
          data: [] as { id: string; source: string; source_id: string }[],
        }),
    launchIds.length
      ? sb.from('launches').select('*').in('id', launchIds)
      : Promise.resolve({ data: [] as Launch[] }),
  ])

  return narratives.map((n) => {
    const sIds = (nSignals ?? [])
      .filter((x) => x.narrative_id === n.id)
      .map((x) => x.signal_id)
    const links = linkRows.filter((x) => x.narrative_id === n.id)
    const pinnedById = new Map(
      links.map((x) => [x.launch_id, Boolean(x.pinned)]),
    )
    const lIds = links.map((x) => x.launch_id)
    const linked = (signals ?? []).filter((s) => sIds.includes(s.id))
    const sources = [...new Set(linked.map((s) => s.source))] as NarrativeCard['sources']
    const source_meta = sources.map((source) => ({
      source,
      live: linked
        .filter((s) => s.source === source)
        .some((s) => !String(s.source_id).startsWith('demo-')),
    }))
    return {
      ...n,
      launches: stripDemoLaunches(
        (launches ?? [])
          .filter((l) => lIds.includes(l.id))
          .map((l) => ({ ...l, pinned: pinnedById.get(l.id) ?? false })),
      ),
      sources,
      source_meta,
    } as NarrativeCard
  })
}

/** Real launches with any matched narratives (Coins tab). */
export async function getCoinsBoard(): Promise<CoinRow[]> {
  const sb = getSupabase()

  if (!sb) {
    const launches = stripDemoLaunches(memoryListLaunches())
    const narratives = memoryListPulse()
    return launches
      .sort(
        (a, b) =>
          new Date(b.launched_at).getTime() - new Date(a.launched_at).getTime(),
      )
      .map((l) => ({
        ...l,
        narratives: narratives
          .filter((n) => n.launches.some((x) => x.id === l.id))
          .map((n) => ({ id: n.id, title: n.title, score: n.attention })),
      }))
  }

  const { data: launches } = await sb
    .from('launches')
    .select('*')
    .order('launched_at', { ascending: false })
    .limit(80)

  const real = stripDemoLaunches((launches as Launch[]) ?? [])
  if (!real.length) return []

  const ids = real.map((l) => l.id)
  const { data: links } = await sb
    .from('narrative_launches')
    .select('narrative_id, launch_id')
    .in('launch_id', ids)

  const narrativeIds = [...new Set((links ?? []).map((x) => x.narrative_id))]
  const { data: narratives } = narrativeIds.length
    ? await sb.from('narratives').select('id, title, attention').in('id', narrativeIds)
    : { data: [] as Array<{ id: string; title: string; attention: number }> }

  return real.map((l) => {
    const nIds = (links ?? [])
      .filter((x) => x.launch_id === l.id)
      .map((x) => x.narrative_id)
    return {
      ...l,
      narratives: (narratives ?? [])
        .filter((n) => nIds.includes(n.id))
        .map((n) => ({
          id: n.id,
          title: n.title,
          score: Number(n.attention) || 0,
        })),
    }
  })
}

export async function getFeedTape(): Promise<FeedItem[]> {
  const sb = getSupabase()
  if (!sb) return memoryListFeed()

  const { data: signals, error } = await sb
    .from('signals')
    .select('*')
    .order('occurred_at', { ascending: false })
    .limit(80)

  if (error || !signals) return []

  const signalIds = signals.map((s) => s.id)
  const { data: nSignals } = await sb
    .from('narrative_signals')
    .select('narrative_id, signal_id')
    .in('signal_id', signalIds)

  const narrativeIds = [...new Set((nSignals ?? []).map((x) => x.narrative_id))]
  const [{ data: narratives }, { data: nLaunches }] = await Promise.all([
    narrativeIds.length
      ? sb.from('narratives').select('id, title').in('id', narrativeIds)
      : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    narrativeIds.length
      ? sb
          .from('narrative_launches')
          .select('narrative_id, launch_id')
          .in('narrative_id', narrativeIds)
      : Promise.resolve({
          data: [] as { narrative_id: string; launch_id: string }[],
        }),
  ])

  const launchIds = [...new Set((nLaunches ?? []).map((x) => x.launch_id))]
  const { data: launches } = launchIds.length
    ? await sb.from('launches').select('*').in('id', launchIds)
    : { data: [] as Launch[] }

  return signals.map((s) => {
    const narrativeId = (nSignals ?? []).find((x) => x.signal_id === s.id)
      ?.narrative_id
    const narrative = (narratives ?? []).find((n) => n.id === narrativeId)
    const lIds = narrative
      ? (nLaunches ?? [])
          .filter((x) => x.narrative_id === narrative.id)
          .map((x) => x.launch_id)
      : []
    return {
      ...s,
      entities: s.entities ?? [],
      launches: stripDemoLaunches(
        (launches ?? []).filter((l) => lIds.includes(l.id)),
      ),
      narrative_title: narrative?.title ?? null,
    } as FeedItem
  })
}

export async function getSettings(): Promise<LifecycleSettings> {
  const sb = getSupabase()
  if (!sb) return memoryGetSettings()
  const { data } = await sb
    .from('lifecycle_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle()
  return (data as LifecycleSettings) ?? memoryGetSettings()
}

export async function updateSettings(
  patch: Partial<Omit<LifecycleSettings, 'id' | 'updated_at'>>,
): Promise<LifecycleSettings> {
  const sb = getSupabase()
  if (!sb) return memoryUpdateSettings(patch)
  const { data, error } = await sb
    .from('lifecycle_settings')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .select('*')
    .single()
  if (error || !data) throw new Error(error?.message ?? 'Failed to update settings')
  return data as LifecycleSettings
}

export async function listLaunches(): Promise<Launch[]> {
  const sb = getSupabase()
  if (!sb) return stripDemoLaunches(memoryListLaunches())
  const { data } = await sb.from('launches').select('*').order('launched_at', {
    ascending: false,
  })
  return stripDemoLaunches((data as Launch[]) ?? [])
}
