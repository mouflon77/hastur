/** Pulse board shelves — client-safe (no D1 / Workers imports). */

/** Stories older than this leave the live shelves and sit in Archived. */
export const PULSE_ACTIVE_MS = 24 * 3600_000

export type PulseView = 'latest' | 'updated' | 'highest' | 'archived' | 'watching'

export function pulseActiveCutoffIso(now = Date.now()): string {
  return new Date(now - PULSE_ACTIVE_MS).toISOString()
}

function withinWindow(iso: string | null | undefined, now = Date.now()): boolean {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return Number.isFinite(t) && now - t <= PULSE_ACTIVE_MS
}

/** First indexed in the last 24h (created_at, not last edit). */
export function isNarrativeLaunchedRecently(
  createdAt: string | null | undefined,
  now = Date.now(),
): boolean {
  return withinWindow(createdAt, now)
}

/** Touched in the last 24h. */
export function isNarrativeActive(
  updatedAt: string,
  now = Date.now(),
): boolean {
  return withinWindow(updatedAt, now)
}

/**
 * Left the Early column via the sentiment formulas.
 * R0 above 2 is Outbreak. R0 from 1 to 2, or a forming/accelerating stage, is Forming.
 */
export function hasLeftEarly(narrative: {
  stage?: string | null
  sentiment_band?: string | null
}): boolean {
  if (narrative.sentiment_band === 'outbreak') return true
  return narrative.stage === 'forming' || narrative.stage === 'accelerating'
}

/**
 * Off the live shelves. Quiet for 24h, or still Early after the first 24h.
 * A later edit does not keep an Early story on the board.
 */
export function isNarrativeArchived(
  narrative: {
    created_at?: string | null
    updated_at: string
    stage?: string | null
    sentiment_band?: string | null
  },
  now = Date.now(),
): boolean {
  if (isNarrativeLaunchedRecently(narrative.created_at || narrative.updated_at, now)) {
    return false
  }
  if (!isNarrativeActive(narrative.updated_at, now)) return true
  return !hasLeftEarly(narrative)
}
