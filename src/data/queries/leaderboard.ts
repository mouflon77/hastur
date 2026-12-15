import { dbAll, dbFirst, dbRun, getDb, nowIso } from '#/data/db'
import { ensureHandleAndShareSchema } from '#/data/ensureSchema'
import { memoryListPulse } from '#/data/memory'
import {
  hydrateNarrativeCards,
  scoreUnscored,
  stampShareCodes,
} from '#/data/queries/pulse'
import { mapNarrative } from '#/data/rows'
import type { NarrativeCard } from '#/data/types'
import {
  cardAthFdv,
  cardBestAthLaunch,
  cardPeakR0,
  type LeaderboardMetric,
  type LeaderboardResponse,
  type LeaderboardWindow,
  leaderboardCutoffIso,
} from '#/lib/leaderboard'
import { isDemoLaunch } from '#/modules/index/demoLaunch'

export {
  cardAthFdv,
  cardBestAthLaunch,
  cardPeakR0,
  type LeaderboardMetric,
  type LeaderboardResponse,
  type LeaderboardWindow,
  leaderboardCutoffIso,
}

const LEADERBOARD_LIMIT = 100
/** Reuse cached D1 snapshot for 2 minutes (matches the 2-minute chain cron). */
const SNAPSHOT_TTL_MS = 2 * 60_000

function withoutRetiredSources(n: NarrativeCard): boolean {
  if (n.category === 'sports') return false
  if (n.sources.includes('tiktok')) return false
  if (n.sources.includes('sports') && n.sources.every((s) => s === 'sports')) {
    return false
  }
  return true
}

function memoryLeaderboard(
  metric: LeaderboardMetric,
  window: LeaderboardWindow,
  now = Date.now(),
): LeaderboardResponse {
  const cutoff = leaderboardCutoffIso(window, now)
  const all = memoryListPulse().filter(withoutRetiredSources)

  if (metric === 'ath') {
    const filtered = all.filter((card) => {
      const ath = cardAthFdv(card)
      if (ath <= 0) return false
      const latestCoinAt = card.launches
        .filter((l) => !isDemoLaunch(l))
        .map((l) => l.ath_fdv_at ?? l.ath_at ?? l.launched_at)
        .sort()
        .pop()
      const stamp = latestCoinAt ?? card.updated_at
      return stamp >= cutoff
    })
    filtered.sort(
      (a, b) =>
        cardAthFdv(b) - cardAthFdv(a) ||
        cardPeakR0(b) - cardPeakR0(a) ||
        b.updated_at.localeCompare(a.updated_at),
    )
    return {
      metric,
      window,
      updatedAt: new Date(now).toISOString(),
      narratives: filtered.slice(0, LEADERBOARD_LIMIT),
    }
  }

  const filtered = all.filter((card) => {
    if (cardPeakR0(card) <= 0) return false
    const stamp = card.r0_peak_at ?? card.updated_at ?? card.created_at
    return stamp >= cutoff
  })
  filtered.sort(
    (a, b) =>
      cardPeakR0(b) - cardPeakR0(a) ||
      (b.v_abn ?? 0) - (a.v_abn ?? 0) ||
      b.updated_at.localeCompare(a.updated_at),
  )
  return {
    metric,
    window,
    updatedAt: new Date(now).toISOString(),
    narratives: filtered.slice(0, LEADERBOARD_LIMIT),
  }
}

async function computeD1Leaderboard(
  db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
  metric: LeaderboardMetric,
  window: LeaderboardWindow,
  now = Date.now(),
): Promise<LeaderboardResponse> {
  const cutoff = leaderboardCutoffIso(window, now)

  const rawRows =
    metric === 'ath'
      ? await dbAll(
          db,
          `SELECT n.*, MAX(COALESCE(l.ath_fdv_usd, l.final_fdv_usd, 0)) AS best_ath_fdv
           FROM narratives n
           INNER JOIN narrative_launches nl ON nl.narrative_id = n.id
           INNER JOIN launches l ON l.id = nl.launch_id
           WHERE n.category != 'sports'
             AND l.id NOT LIKE 'demo-%'
             AND l.address NOT LIKE 'Demo%'
             AND COALESCE(l.ath_fdv_usd, l.final_fdv_usd, 0) > 0
             AND COALESCE(l.ath_fdv_at, l.ath_at, l.launched_at, n.updated_at) >= ?
           GROUP BY n.id
           ORDER BY best_ath_fdv DESC, COALESCE(n.r0_peak, n.r0, 0) DESC, n.updated_at DESC
           LIMIT ?`,
          [cutoff, LEADERBOARD_LIMIT],
        )
      : await dbAll(
          db,
          `SELECT n.*
           FROM narratives n
           WHERE n.category != 'sports'
             AND COALESCE(n.r0_peak, n.r0) IS NOT NULL
             AND COALESCE(n.r0_peak_at, n.updated_at, n.created_at) >= ?
           ORDER BY COALESCE(n.r0_peak, n.r0) DESC, COALESCE(n.v_abn, 0) DESC, n.updated_at DESC
           LIMIT ?`,
          [cutoff, LEADERBOARD_LIMIT],
        )

  const narratives = rawRows.map(mapNarrative)
  await stampShareCodes(narratives)
  await scoreUnscored(narratives)
  const cards = await hydrateNarrativeCards(narratives)

  let sorted =
    metric === 'ath'
      ? cards
          .filter((c) => cardAthFdv(c) > 0)
          .sort(
            (a, b) =>
              cardAthFdv(b) - cardAthFdv(a) ||
              cardPeakR0(b) - cardPeakR0(a) ||
              b.updated_at.localeCompare(a.updated_at),
          )
      : cards.sort(
          (a, b) =>
            cardPeakR0(b) - cardPeakR0(a) ||
            (b.v_abn ?? 0) - (a.v_abn ?? 0) ||
            b.updated_at.localeCompare(a.updated_at),
        )

  // Deduplicate by lead coin on the ATH leaderboard so the same launch
  // can never appear across multiple leaderboard rows.
  if (metric === 'ath') {
    const seenLaunchIds = new Set<string>()
    sorted = sorted.filter((card) => {
      const best = cardBestAthLaunch(card)
      if (!best) return false
      const key = best.id
      if (seenLaunchIds.has(key)) return false
      seenLaunchIds.add(key)
      return true
    })
  }

  const updatedAt = nowIso()
  const response: LeaderboardResponse = {
    metric,
    window,
    updatedAt,
    narratives: sorted.slice(0, LEADERBOARD_LIMIT),
  }

  try {
    await dbRun(
      db,
      `INSERT INTO leaderboard_snapshots (metric, window, payload_json, computed_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(metric, window) DO UPDATE SET
         payload_json = excluded.payload_json,
         computed_at = excluded.computed_at`,
      [metric, window, JSON.stringify(response.narratives), updatedAt],
    )
  } catch (err) {
    console.error('[leaderboard] snapshot write failed', err)
  }

  return response
}

export async function getLeaderboard(opts?: {
  metric?: LeaderboardMetric
  window?: LeaderboardWindow
  forceRefresh?: boolean
}): Promise<LeaderboardResponse> {
  const metric: LeaderboardMetric = opts?.metric ?? 'ath'
  const window: LeaderboardWindow = opts?.window ?? '1d'
  const now = Date.now()

  const db = await getDb()
  if (!db) {
    return memoryLeaderboard(metric, window, now)
  }

  await ensureHandleAndShareSchema(db)

  if (!opts?.forceRefresh) {
    try {
      const snap = await dbFirst<{
        payload_json: string
        computed_at: string
      }>(
        db,
        `SELECT payload_json, computed_at
         FROM leaderboard_snapshots
         WHERE metric = ? AND window = ?`,
        [metric, window],
      )
      if (snap?.payload_json && snap?.computed_at) {
        const ageMs = now - Date.parse(snap.computed_at)
        if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < SNAPSHOT_TTL_MS) {
          const parsed = JSON.parse(snap.payload_json) as NarrativeCard[]
          if (Array.isArray(parsed)) {
            return {
              metric,
              window,
              updatedAt: snap.computed_at,
              narratives: parsed,
            }
          }
        }
      }
    } catch (err) {
      console.error('[leaderboard] snapshot read failed', err)
    }
  }

  return computeD1Leaderboard(db, metric, window, now)
}

/** Clear cached snapshots when an admin manually attaches or detaches a coin. */
export async function invalidateLeaderboardSnapshots(
  metric?: LeaderboardMetric,
): Promise<void> {
  const db = await getDb()
  if (!db) return
  try {
    await ensureHandleAndShareSchema(db)
    if (metric) {
      await dbRun(
        db,
        `DELETE FROM leaderboard_snapshots WHERE metric = ?`,
        [metric],
      )
    } else {
      await dbRun(db, `DELETE FROM leaderboard_snapshots`)
    }
  } catch {
    /* ignore */
  }
}
