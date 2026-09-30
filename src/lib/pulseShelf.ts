/** Pulse board shelves — client-safe (no D1 / Workers imports). */

/** Stories older than this leave Latest/Highest and sit in Archived. */
export const PULSE_ACTIVE_MS = 24 * 3600_000

export type PulseView = 'latest' | 'highest' | 'archived'

export function pulseActiveCutoffIso(now = Date.now()): string {
  return new Date(now - PULSE_ACTIVE_MS).toISOString()
}

export function isNarrativeActive(
  updatedAt: string,
  now = Date.now(),
): boolean {
  const t = new Date(updatedAt).getTime()
  return Number.isFinite(t) && now - t <= PULSE_ACTIVE_MS
}
