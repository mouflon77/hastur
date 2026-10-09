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
import { recordDustLane } from '#/data/queries/analytics'
import { fetchPumpfunGraduations } from '#/modules/chain/pumpfun'
import { fetchPonsGraduations } from '#/modules/chain/pons'
import { fetchLaunchPrices, fetchLaunchSupplies, isStubPrice } from '#/modules/chain/prices'
import { ensureHandleAndShareSchema } from '#/data/ensureSchema'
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
  await ensureHandleAndShareSchema(db)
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

const WEEK_MS = 7 * 24 * 3600_000

/**
 * Dust ends the coin.
 * - No real price after the idle window (default 24h): the new-coin day is over.
 * - Real price down dust_drawdown_pct from ATH: the run is over.
 * - Older than 7 days: stop even if it never quite died.
 */
function shouldDust(
  launch: Launch,
  settings: LifecycleSettings,
  latestPrice: number | null,
  now = Date.now(),
): boolean {
  const launched = new Date(launch.launched_at).getTime()
  if (!Number.isFinite(launched)) return false
  const age = now - launched
  if (age >= WEEK_MS) return true
  const idleMs = Number(settings.dust_idle_hours) * 3600_000
  const price = latestPrice ?? launch.ath_usd ?? launch.first_price_usd
  const real =
    price != null && price > 0 && !isStubPrice(launch.address, price)
  if (!real) return age >= idleMs
  const ath = launch.ath_usd
  if (ath == null || ath <= 0 || isStubPrice(launch.address, ath)) return false
  const drawdown = ((ath - price) / ath) * 100
  return drawdown >= Number(settings.dust_drawdown_pct)
}

/** Apply the age rules without a price call. A few per pass so the cron stays small. */
async function markDust(
  launches: Launch[],
  settings: LifecycleSettings,
): Promise<number> {
  const due = launches
    .filter(
      (launch) =>
        launch.lifecycle_stage !== 'dust' && shouldDust(launch, settings, null),
    )
    .sort(
      (a, b) =>
        new Date(a.launched_at).getTime() - new Date(b.launched_at).getTime(),
    )
    .slice(0, 40)
  const now = new Date().toISOString()
  for (const launch of due) {
    await patchLaunch(launch.id, {
      lifecycle_stage: 'dust',
      dust_at: now,
    })
    await recordDustLane(launch.id, launch.launched_at, now)
    launch.lifecycle_stage = 'dust'
    launch.dust_at = now
  }
  return due.length
}

export async function runLifecyclePass(opts?: {
  maxTicks?: number
}): Promise<{
  graduated: number
  ticked: number
  dusted: number
}> {
  const settings = await getLifecycleSettings()
  const launches = await loadLaunches()
  let dusted = await markDust(launches, settings)
  const active = launches
    .filter((l) => l.lifecycle_stage !== 'dust')
    .sort(
      (a, b) =>
        new Date(b.launched_at).getTime() - new Date(a.launched_at).getTime(),
    )
  // Newest first; cap so price+D1 writes stay under CF subrequest limits.
  const toTick = active.slice(0, opts?.maxTicks ?? MAX_PRICE_TICKS)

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

  const priceById = await fetchLaunchPrices(toTick)
  const supplyById = await fetchLaunchSupplies(
    toTick.filter((launch) => launch.total_supply == null || launch.total_supply <= 0),
  )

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
      const storedFirst = launch.first_price_usd
      const first =
        storedFirst != null && !isStubPrice(launch.address, storedFirst)
          ? storedFirst
          : tick.price_usd
      let ath = launch.ath_usd
      let athAt = launch.ath_at
      if (
        ath == null ||
        isStubPrice(launch.address, ath) ||
        tick.price_usd >= ath
      ) {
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

      const supply =
        launch.total_supply != null && launch.total_supply > 0
          ? launch.total_supply
          : (supplyById.get(launch.id) ?? null)
      const fdv = supply != null ? tick.price_usd * supply : null
      const patch: Partial<Launch> = {
        first_price_usd: first,
        ath_usd: ath,
        ath_at: athAt,
        lifecycle_stage: stage,
        ...(supply != null ? { total_supply: supply, final_fdv_usd: fdv } : {}),
      }

      if (
        shouldDust(
          { ...launch, ath_usd: ath, first_price_usd: first },
          settings,
          tick.price_usd,
        )
      ) {
        patch.lifecycle_stage = 'dust'
        patch.dust_at = now
        patch.final_price_usd = tick.price_usd
        patch.final_mcap_usd = tick.mcap_usd
        await patchLaunch(launch.id, patch)
        await recordDustLane(launch.id, launch.launched_at, now)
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
