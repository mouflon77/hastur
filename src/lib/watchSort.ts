import type { NarrativeCard } from "#/data/types";
import { narrativeLane } from "#/components/pulse/NarrativeBoard";
import { laneRank } from "#/components/pulse/StageMoveCapsule";
import type { StoryLane } from "#/lib/tokenAnalytics";

/** Watched shelf: stage movers → rising R₀ → recently updated. */
export function sortWatchedNarratives(
	narratives: NarrativeCard[],
	laneAtWatch: Record<string, StoryLane>,
): NarrativeCard[] {
	return [...narratives].sort((a, b) => {
		const aLane = narrativeLane(a);
		const bLane = narrativeLane(b);
		const aFrom = laneAtWatch[a.id];
		const bFrom = laneAtWatch[b.id];
		const aMoved =
			aFrom && aFrom !== aLane
				? Math.abs(laneRank(aLane) - laneRank(aFrom))
				: 0;
		const bMoved =
			bFrom && bFrom !== bLane
				? Math.abs(laneRank(bLane) - laneRank(bFrom))
				: 0;
		if (aMoved !== bMoved) return bMoved - aMoved;

		const aUp = a.r0_trend === "up" ? 1 : 0;
		const bUp = b.r0_trend === "up" ? 1 : 0;
		if (aUp !== bUp) return bUp - aUp;

		return b.updated_at.localeCompare(a.updated_at);
	});
}
