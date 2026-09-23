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
 */
export async function runChainPass(): Promise<ChainPassResult> {
  await hydrateMatchContext()
  const [pump, pons] = await Promise.all([
    fetchPumpfunLaunches(),
    fetchPonsLaunches(),
  ])
  const raw = [...pump, ...pons]
  const saved = raw.length ? await upsertLaunches(raw) : []
  const linked = await relinkLaunchesToNarratives()
  const life = await runLifecyclePass()

  return {
    pumpfun: pump.length,
    pons: pons.length,
    launches: saved.length,
    linked,
    graduated: life.graduated,
    ticked: life.ticked,
    dusted: life.dusted,
  }
}
