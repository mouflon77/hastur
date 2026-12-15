import { cn } from "#/lib/cn";
import type { StoryLane } from "#/lib/tokenAnalytics";

const DOT: Record<StoryLane, string> = {
	early: "bg-signal",
	forming: "bg-cool",
	outbreak: "bg-red-500",
};

const LABEL: Record<StoryLane, string> = {
	early: "Early",
	forming: "Forming",
	outbreak: "Outbreak",
};

const RANK: Record<StoryLane, number> = {
	early: 0,
	forming: 1,
	outbreak: 2,
};

/** Bottom-right capsule: from-lane → to-lane with an up/down arrow. */
export function StageMoveCapsule({
	from,
	to,
	className,
}: {
	from: StoryLane;
	to: StoryLane;
	className?: string;
}) {
	if (from === to) return null;
	const up = RANK[to] > RANK[from];
	return (
		<span
			title={`Moved ${LABEL[from]} → ${LABEL[to]}`}
			className={cn(
				"inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/55 px-1.5 py-0.5 text-[10px] font-bold shadow-[0_4px_12px_rgba(0,0,0,0.35)] backdrop-blur-sm",
				className,
			)}
		>
			<span className={cn("h-1.5 w-1.5 rounded-full", DOT[from])} />
			<span
				aria-hidden
				className={cn(
					"text-[9px] leading-none",
					up ? "text-signal" : "text-red-400",
				)}
			>
				{up ? "↑" : "↓"}
			</span>
			<span className={cn("h-1.5 w-1.5 rounded-full", DOT[to])} />
			<span className="sr-only">
				Moved from {LABEL[from]} to {LABEL[to]}
			</span>
		</span>
	);
}

export function laneRank(lane: StoryLane): number {
	return RANK[lane];
}
