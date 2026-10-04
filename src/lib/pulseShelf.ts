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
