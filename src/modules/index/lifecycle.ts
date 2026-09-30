import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
import {
  memoryAddTick,
  memoryLatestTick,
  memoryPruneTicks,
  memoryUpdateLaunch,
  memoryGetSettings,
  memoryListLaunches,
} from '#/data/memory'
import { mapLaunch, mapSettings } from '#/data/rows'
import { fetchPumpfunGraduations } from '#/modules/chain/pumpfun'
import { fetchPonsGraduations } from '#/modules/chain/pons'
import { fetchLaunchPrices } from '#/modules/chain/prices'
import type { Launch, LifecycleSettings } from '#/data/types'

/** Cap price ticks per pass — CF Workers subrequest budget (~1000) is shared with D1. */
const MAX_PRICE_TICKS = 48

export async function getLifecycleSettings(): Promise<LifecycleSettings> {
  const db = await getDb()
  if (!db) return memoryGetSettings()
  const row = await dbFirst(db, `SELECT * FROM lifecycle_settings WHERE id = 1`)
  return row ? mapSettings(row) : memoryGetSettings()
}

async function loadLaunches(): Promise<Launch[]> {
  const db = await getDb()
  if (!db) return memoryListLaunches()
  return (await dbAll(db, `SELECT * FROM launches`)).map(mapLaunch)
}

async function patchLaunch(id: string, patch: Partial<Launch>) {
  const db = await getDb()
  if (!db) return memoryUpdateLaunch(id, patch)

  const keys = Object.keys(patch) as Array<keyof Launch>
  if (!keys.length) return
  const sets = keys.map((k) => `${k} = ?`).join(', ')
  const values = keys.map((k) => {
    const v = patch[k]
    return v === undefined ? null : v
  })
  await dbRun(db, `UPDATE launches SET ${sets} WHERE id = ?`, [...values, id])
}

async function addTick(launchId: string, price: number, mcap: number | null) {
  const db = await getDb()
  if (!db) {
    memoryAddTick(launchId, price, mcap)
    return
  }
  await dbRun(
    db,
    `INSERT INTO launch_ticks (id, launch_id, price_usd, mcap_usd, observed_at)
     VALUES (?, ?, ?, ?, ?)`,
    [newId(), launchId, price, mcap, nowIso()],
  )
}

export async function pruneTicks(launchId: string) {
  const db = await getDb()
  if (!db) {
    memoryPruneTicks(launchId)
    return
  }
  await dbRun(db, `DELETE FROM launch_ticks WHERE launch_id = ?`, [launchId])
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
  const active = launches
    .filter((l) => l.lifecycle_stage !== 'dust')
    .sort(
      (a, b) =>
        new Date(b.launched_at).getTime() - new Date(a.launched_at).getTime(),
    )
  // Newest first; cap so price+D1 writes stay under CF subrequest limits.
  const toTick = active.slice(0, MAX_PRICE_TICKS)

  const pumpMints = toTick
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

  const priceById = await fetchLaunchPrices(toTick)

  for (const launch of toTick) {
    try {
      // Graduate
      if (
        launch.lifecycle_stage === 'launched' &&
        (gradSet.has(launch.address.toLowerCase()) ||
          (launch.venue === 'pons' &&
            launch.chain === 'robinhood' &&
            launch.first_price_usd))
      ) {
        await patchLaunch(launch.id, {
          lifecycle_stage: 'graduated',
          graduated_at: new Date().toISOString(),
        })
        launch.lifecycle_stage = 'graduated'
        graduated += 1
      }

      const tick = priceById.get(launch.id) ?? null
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
      if (
        shouldDust(
          { ...launch, ath_usd: ath },
          settings,
          tick.price_usd,
          tick.mcap_usd,
          latestTickAt,
        )
      ) {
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
    } catch (e) {
      console.error('[lifecycle] launch failed', launch.id, e)
    }
  }

  return { graduated, ticked, dusted }
}

export { memoryLatestTick }
