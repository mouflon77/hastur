import { invalidateLeaderboardSnapshots } from '#/data/queries/leaderboard'
import { hydrateMatchContext } from '#/data/queries/match'
import { fetchPumpfunLaunches } from '#/modules/chain/pumpfun'
import { fetchPonsLaunches } from '#/modules/chain/pons'
import { runLifecyclePass } from '#/modules/index/lifecycle'
import {
  relinkLaunchesToNarratives,
  upsertLaunches,
} from '#/modules/index/upsert'

export type ChainPassResult = {
  pumpfun: number
  pons: number
  launches: number
  linked: number
  graduated: number
  ticked: number
  dusted: number
}

/**
 * Launch ingest + rematch with Settings match brain + lifecycle prices.
 * Never throw out of cron — log and return zeros so the trigger stays healthy.
 */
export async function runChainPass(opts?: {
  light?: boolean
}): Promise<ChainPassResult> {
  try {
    await hydrateMatchContext()
    // Price story coins before launch ingest. Ingest also calls DexScreener, and
    // a second call from this worker often comes back empty, which left outbreak
    // tokens with no stored price.
    const life = await runLifecyclePass(opts?.light ? { maxTicks: 4 } : undefined)
    const [pump, pons] = await Promise.all([
      fetchPumpfunLaunches(opts?.light ? 8 : 40).catch((e) => {
        console.error('[chain] pumpfun failed', e)
        return [] as Awaited<ReturnType<typeof fetchPumpfunLaunches>>
      }),
      fetchPonsLaunches().catch((e) => {
        console.error('[chain] pons failed', e)
        return [] as Awaited<ReturnType<typeof fetchPonsLaunches>>
      }),
    ])
    const raw = opts?.light ? [...pump, ...pons].slice(0, 8) : [...pump, ...pons]
    const saved = raw.length ? await upsertLaunches(raw) : []
    // Relink walks every narrative. That alone exceeds the free-plan cron CPU cap.
    const linked = opts?.light
      ? 0
      : await relinkLaunchesToNarratives().catch((e) => {
          console.error('[chain] relink failed', e)
          return 0
        })

    if (life.ticked > 0 || linked > 0) {
      await invalidateLeaderboardSnapshots('ath')
    }

    return {
      pumpfun: pump.length,
      pons: pons.length,
      launches: saved.length,
      linked,
      graduated: life.graduated,
      ticked: life.ticked,
      dusted: life.dusted,
    }
  } catch (e) {
    console.error('[chain] pass failed', e)
    return {
      pumpfun: 0,
      pons: 0,
      launches: 0,
      linked: 0,
      graduated: 0,
      ticked: 0,
      dusted: 0,
    }
  }
}
