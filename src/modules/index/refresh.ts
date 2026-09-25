import { getAlchemyKey } from '#/modules/chain/client'
import { fetchNewsSignals, fetchSportsSignals } from '#/modules/ingest/news'
import { fetchXSignals } from '#/modules/ingest/x'
import { demoLaunches, demoSignals } from '#/modules/ingest/demo'
import { fetchPumpfunLaunches } from '#/modules/chain/pumpfun'
import { fetchPonsLaunches } from '#/modules/chain/pons'
import { evaluateLore } from '#/modules/index/lore'
import {
  upsertLaunches,
  upsertSignals,
  writeClustersFromSignals,
} from '#/modules/index/upsert'
import { hydrateMatchContext } from '#/data/queries/match'
import type { RawSignal } from '#/data/types'

/** Drop untoward / heavy-negative news before it enters the index. */
function gateSafeSignals(raw: RawSignal[]): RawSignal[] {
  return raw.filter((s) => {
    const verdict = evaluateLore({
      title: '',
      body: s.body,
      entities: s.entities,
      engagement: s.engagement,
      source: s.source,
    })
    return verdict.safe
  })
}

export type RefreshIndexResult = {
  signals: number
  launches: number
  narratives: number
  linked: number
  sources: {
    x: number
    news: number
    sports: number
    pumpfun: number
    pons: number
  }
}

/**
 * Full or social-only index refresh.
 * `chain: false` skips Alchemy/pump/Pons.
 * Demo fill only when the relevant keys are missing — never mix demos with live Alchemy.
 */
export async function runRefreshIndex(opts?: {
  chain?: boolean
}): Promise<RefreshIndexResult> {
  await hydrateMatchContext()
  const chain = opts?.chain !== false
  const alchemy = Boolean(getAlchemyKey())
  const hasX = Boolean(process.env.X_BEARER_TOKEN?.trim())

  const [x, news, sports, pump, pons] = await Promise.all([
    fetchXSignals(),
    fetchNewsSignals(),
    fetchSportsSignals(),
    chain ? fetchPumpfunLaunches() : Promise.resolve([]),
    chain ? fetchPonsLaunches() : Promise.resolve([]),
  ])

  let signals = [...x, ...news, ...sports]
  let launches = [...pump, ...pons]

  // Preview-only fill: no live X → sample lore (never mix with live social).
  if (chain && !hasX && x.length === 0) {
    signals = [...signals, ...demoSignals()]
  }
  if (chain && signals.length === 0 && !hasX) signals = demoSignals()
  // Never inject demo mints when Alchemy is configured — empty is honest.
  if (chain && launches.length === 0 && !alchemy) launches = demoLaunches()

  signals = gateSafeSignals(signals)

  const newsish = signals.filter((s) => s.source === 'news' || s.source === 'sports')
  const social = signals.filter((s) => s.source === 'x')
  const capped =
    social.length >= 8
      ? [
          ...social,
          ...newsish
            .sort((a, b) => (b.engagement ?? 0) - (a.engagement ?? 0))
            .slice(0, 12),
        ]
      : signals

  const savedSignals = capped.length ? await upsertSignals(capped) : []
  const savedLaunches = launches.length ? await upsertLaunches(launches) : []
  const { narratives, linked } =
    savedSignals.length > 0
      ? await writeClustersFromSignals(savedSignals)
      : { narratives: 0, linked: 0 }

  return {
    signals: savedSignals.length,
    launches: savedLaunches.length,
    narratives,
    linked,
    sources: {
      x: x.length,
      news: news.length,
      sports: sports.length,
      pumpfun: pump.length,
      pons: pons.length,
    },
  }
}
