import { getSupabase } from '#/data/server'
import {
  memoryAddTick,
  memoryLatestTick,
  memoryPruneTicks,
  memoryUpdateLaunch,
  memoryGetSettings,
  memoryListLaunches,
} from '#/data/memory'
import { fetchPumpfunGraduations } from '#/modules/chain/pumpfun'
import { fetchPonsGraduations } from '#/modules/chain/pons'
import { fetchLaunchPrice } from '#/modules/chain/prices'
import type { Launch, LifecycleSettings } from '#/data/types'

export async function getLifecycleSettings(): Promise<LifecycleSettings> {
  const sb = getSupabase()
  if (!sb) return memoryGetSettings()
  const { data } = await sb
    .from('lifecycle_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle()
  return (data as LifecycleSettings) ?? memoryGetSettings()
}

async function loadLaunches(): Promise<Launch[]> {
  const sb = getSupabase()
  if (!sb) return memoryListLaunches()
  const { data } = await sb.from('launches').select('*')
  return (data as Launch[]) ?? []
}

async function patchLaunch(id: string, patch: Partial<Launch>) {
  const sb = getSupabase()
  if (!sb) return memoryUpdateLaunch(id, patch)
  await sb.from('launches').update(patch).eq('id', id)
}

async function addTick(launchId: string, price: number, mcap: number | null) {
  const sb = getSupabase()
  if (!sb) {
    memoryAddTick(launchId, price, mcap)
    return
  }
  await sb.from('launch_ticks').insert({
    launch_id: launchId,
    price_usd: price,
    mcap_usd: mcap,
    observed_at: new Date().toISOString(),
  })
}

export async function pruneTicks(launchId: string) {
  const sb = getSupabase()
  if (!sb) {
    memoryPruneTicks(launchId)
    return
  }
  await sb.from('launch_ticks').delete().eq('launch_id', launchId)
}

function shouldDust(
  launch: Launch,
  settings: LifecycleSettings,
  latestPrice: number | null,
  latestMcap: number | null,
  latestTickAt: string | null,
): boolean {
  if (!launch.ath_usd || latestPrice == null) return false
  const drawdown =
    ((launch.ath_usd - latestPrice) / launch.ath_usd) * 100
  const drawdownHit = drawdown >= Number(settings.dust_drawdown_pct)
  const idleHours =
    latestTickAt != null
      ? (Date.now() - new Date(latestTickAt).getTime()) / 3600_000
      : Number.POSITIVE_INFINITY
  const idleHit = idleHours >= settings.dust_idle_hours
  const mcapHit =
    latestMcap != null && latestMcap <= Number(settings.dust_max_mcap_usd)
  // Default: drawdown AND (idle OR mcap floor)
  return drawdownHit && (idleHit || mcapHit)
}

export async function runLifecyclePass(): Promise<{
  graduated: number
  ticked: number
  dusted: number
}> {
  const settings = await getLifecycleSettings()
  const launches = await loadLaunches()
  const active = launches.filter((l) => l.lifecycle_stage !== 'dust')

  const pumpMints = active
    .filter((l) => l.venue === 'pumpfun')
    .map((l) => l.address)
  const [pumpGrads, ponsGrads] = await Promise.all([
    fetchPumpfunGraduations(pumpMints),
    fetchPonsGraduations(),
  ])
  const gradSet = new Set(
    [...pumpGrads, ...ponsGrads].map((a) => a.toLowerCase()),
  )

  let graduated = 0
  let ticked = 0
  let dusted = 0

  for (const launch of active) {
    // Graduate
    if (
      launch.lifecycle_stage === 'launched' &&
      (gradSet.has(launch.address.toLowerCase()) ||
        (launch.venue === 'pons' && launch.chain === 'robinhood' && launch.first_price_usd))
    ) {
      await patchLaunch(launch.id, {
        lifecycle_stage: 'graduated',
        graduated_at: new Date().toISOString(),
      })
      launch.lifecycle_stage = 'graduated'
      graduated += 1
    }

    const tick = await fetchLaunchPrice(launch)
    if (!tick) continue
    await addTick(launch.id, tick.price_usd, tick.mcap_usd)
    ticked += 1

    const now = new Date().toISOString()
    const first = launch.first_price_usd ?? tick.price_usd
    let ath = launch.ath_usd ?? tick.price_usd
    let athAt = launch.ath_at
    if (tick.price_usd >= (ath ?? 0)) {
      ath = tick.price_usd
      athAt = now
    }

    let stage = launch.lifecycle_stage
    if (
      stage !== 'dust' &&
      first > 0 &&
      (ath ?? 0) >= first * Number(settings.ath_multiple)
    ) {
      stage = 'ath'
    } else if (stage === 'launched' && launch.graduated_at) {
      stage = 'graduated'
    }

    const patch: Partial<Launch> = {
      first_price_usd: first,
      ath_usd: ath,
      ath_at: athAt,
      lifecycle_stage: stage,
    }

    const latestTickAt = now
    if (shouldDust({ ...launch, ath_usd: ath }, settings, tick.price_usd, tick.mcap_usd, latestTickAt)) {
      patch.lifecycle_stage = 'dust'
      patch.dust_at = now
      patch.final_price_usd = tick.price_usd
      patch.final_mcap_usd = tick.mcap_usd
      await patchLaunch(launch.id, patch)
      await pruneTicks(launch.id)
      dusted += 1
      continue
    }

    await patchLaunch(launch.id, patch)
  }

  return { graduated, ticked, dusted }
}

export { memoryLatestTick }
