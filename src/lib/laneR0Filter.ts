/** Per-lane minimum R₀ filter for the Pulse board (local only). */

import type { StoryLane } from "#/lib/tokenAnalytics";

const KEY = "hastur_lane_min_r0";

export type LaneMinR0 = Record<StoryLane, number>;

export const DEFAULT_LANE_MIN_R0: LaneMinR0 = {
	early: 0,
	forming: 0,
	outbreak: 0,
};

export function readLaneMinR0(): LaneMinR0 {
	if (typeof localStorage === "undefined") return { ...DEFAULT_LANE_MIN_R0 };
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return { ...DEFAULT_LANE_MIN_R0 };
		const parsed = JSON.parse(raw) as Partial<LaneMinR0>;
		return {
			early: clampMin(parsed.early),
			forming: clampMin(parsed.forming),
			outbreak: clampMin(parsed.outbreak),
		};
	} catch {
		return { ...DEFAULT_LANE_MIN_R0 };
	}
}

export function writeLaneMinR0(next: LaneMinR0) {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(
			KEY,
			JSON.stringify({
				early: clampMin(next.early),
				forming: clampMin(next.forming),
				outbreak: clampMin(next.outbreak),
			}),
		);
	} catch {
		/* private mode */
	}
}

function clampMin(value: unknown): number {
	const n = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(n) || n <= 0) return 0;
	return Math.min(20, Math.round(n * 100) / 100);
}
