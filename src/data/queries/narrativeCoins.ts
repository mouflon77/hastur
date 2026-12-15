import { dbAll, dbFirst, dbRun, getDb } from '#/data/db'
import {
  memoryDeleteLaunch,
  memoryListLaunches,
  memoryNarrativeLaunchIds,
  memoryPinNarrativeLaunch,
  memoryUnpinNarrativeLaunch,
} from '#/data/memory'
import { mapLaunch } from '#/data/rows'
import { getCoinsBoard, getNarrativeCard } from '#/data/queries/pulse'
import { hydrateMatchContext, getMatchBrain } from '#/data/queries/match'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import {
  contextFromBrain,
  matchLaunchesToNarrativeSmart,
} from '#/modules/index/match'
import type { CoinRow, NarrativeCard } from '#/data/types'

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
export async function searchNarrativeCoins(narrativeId: string): Promise<{
  narrativeId: string
  title: string
  hits: NarrativeCoinHit[]
}> {
  await hydrateMatchContext()
  const brain = await getMatchBrain()

  const narrative = await getNarrativeCard(narrativeId)
  if (!narrative) throw new Error('Narrative not found')

  const db = await getDb()
  const launches = db
    ? (
        await dbAll(
          db,
          `SELECT * FROM launches ORDER BY launched_at DESC LIMIT 200`,
        )
      ).map(mapLaunch)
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
  const db = await getDb()
  if (!db) {
    memoryPinNarrativeLaunch(narrativeId, launchId, true)
  } else {
    await dbRun(
      db,
      `INSERT INTO narrative_launches (narrative_id, launch_id, pinned)
       VALUES (?, ?, 1)
       ON CONFLICT(narrative_id, launch_id) DO UPDATE SET pinned = 1`,
      [narrativeId, launchId],
    )
  }

  const n = await getNarrativeCard(narrativeId)
  if (!n) throw new Error('Narrative not found')
  return n
}

/** Remove a launch link from a narrative. Optionally train a Match Lab negative. */
export async function detachNarrativeLaunch(
  narrativeId: string,
  launchId: string,
  opts?: { trainWrong?: boolean; createdBy?: string | null },
): Promise<NarrativeCard> {
  const db = await getDb()
  const cardBefore = await getNarrativeCard(narrativeId)
  const launch = cardBefore?.launches.find((row) => row.id === launchId) ?? null

  if (!db) {
    memoryUnpinNarrativeLaunch(narrativeId, launchId)
  } else {
    await dbRun(
      db,
      `DELETE FROM narrative_launches WHERE narrative_id = ? AND launch_id = ?`,
      [narrativeId, launchId],
    )
  }

  if (opts?.trainWrong && launch && cardBefore) {
    try {
      const { upsertMatchRule } = await import('#/data/queries/matchRules')
      const phrase =
        cardBefore.title.trim().slice(0, 160) ||
        (cardBefore.thesis ?? '').trim().slice(0, 160) ||
        'wrong auto-link'
      await upsertMatchRule({
        kind: 'negative',
        phrase,
        coin_symbol: launch.symbol,
        coin_name: launch.name,
        coin_address: launch.address,
        rationale: 'Wrong auto-link — detached in Pulse',
        created_by: opts.createdBy ?? null,
      })
      const { rematchNarrativesByIds } = await import('#/modules/index/upsert')
      await rematchNarrativesByIds([narrativeId])
    } catch (error) {
      console.error('[match] train-on-detach failed', narrativeId, launchId, error)
    }
  }

  const n = await getNarrativeCard(narrativeId)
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
  | {
      status: 'ambiguous'
      candidates: import('#/data/queries/resolveLaunch').ResolvedLaunch[]
    }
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
  const db = await getDb()
  if (!db) return memoryNarrativeLaunchIds(narrativeId)
  const rows = await dbAll<{ launch_id: string; pinned: number }>(
    db,
    `SELECT launch_id, pinned FROM narrative_launches WHERE narrative_id = ?`,
    [narrativeId],
  )
  return rows.map((r) => ({
    launch_id: r.launch_id,
    pinned: Boolean(r.pinned),
  }))
}

/** Remove a launch from the admin coin rail (and all narrative links). */
export async function deleteLaunch(launchId: string): Promise<boolean> {
  const db = await getDb()
  if (!db) return memoryDeleteLaunch(launchId)

  const row = await dbFirst(db, `SELECT id FROM launches WHERE id = ?`, [
    launchId,
  ])
  if (!row) return false

  await dbRun(db, `DELETE FROM narrative_launches WHERE launch_id = ?`, [
    launchId,
  ])
  await dbRun(db, `DELETE FROM launch_ticks WHERE launch_id = ?`, [launchId])
  await dbRun(db, `DELETE FROM launches WHERE id = ?`, [launchId])
  return true
}

/** Resolve / import a CA and return the updated coins board row. */
export async function addLaunchByCa(query: string): Promise<CoinRow> {
  const { resolveForPin } = await import('#/data/queries/resolveLaunch')
  const { kind, candidates } = await resolveForPin(query)
  if (!kind || (kind !== 'evm' && kind !== 'solana')) {
    throw new Error('Paste a full contract address (Solana or 0x…)')
  }
  if (!candidates.length) {
    throw new Error('CA not found on DexScreener — check the address')
  }
  if (candidates.length > 1) {
    throw new Error('Multiple matches — paste the full CA')
  }
  const id = candidates[0]!.id
  const board = await getCoinsBoard()
  const row = board.find((c) => c.id === id)
  if (!row) {
    throw new Error('Launch imported but not on board yet — Refresh')
  }
  return row
}
