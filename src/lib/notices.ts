export type NoticeTrend = "up" | "down" | "flat";
export type NoticeKind =
	| "trend"
	| "near"
	| "forming"
	| "outbreak"
	| "reach"
	| "launch"
	| "admin";

export type NoticePrefs = {
	near: boolean;
	forming: boolean;
	outbreak: boolean;
	reach: boolean;
	messages: boolean;
	/** Opt in for crucial messages and announcements by email. */
	mail: boolean;
};

export type InboxNotice = {
	id: string;
	kind: NoticeKind;
	title: string;
	body: string;
	href: string | null;
	created_at: string;
	read: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function cleanWatchIds(ids: string[]): string[] {
	return [
		...new Set(ids.map((id) => id.trim()).filter((id) => UUID.test(id))),
	].slice(0, 40);
}

export const NEAR_R0 = 0.8;
export const X_IMPRESSION_ALERT = 50_000;

export type NarrativeMilestone = "near" | "forming" | "outbreak" | "reach";

/** First look is stored and not announced. A jump lands on the furthest stage. */
export function narrativeMilestones(input: {
	previous: {
		r0: number | null;
		band: string | null;
		xAlerted: boolean;
	} | null;
	next: { r0: number | null; band: string | null };
	xImpressions: number;
}): NarrativeMilestone[] {
	if (!input.previous || input.previous.r0 == null) {
		if (input.xImpressions >= X_IMPRESSION_ALERT && !input.previous?.xAlerted) {
			return ["reach"];
		}
		return [];
	}
	const kinds: NarrativeMilestone[] = [];
	const prevBand = input.previous.band;
	const nextBand = input.next.band;
	const prevR0 = input.previous.r0;
	const nextR0 = input.next.r0;
	if (nextBand === "outbreak" && prevBand !== "outbreak") {
		kinds.push("outbreak");
	} else if (
		nextBand === "endemic" &&
		prevBand !== "endemic" &&
		prevBand !== "outbreak"
	) {
		kinds.push("forming");
	} else if (
		prevR0 < NEAR_R0 &&
		nextR0 != null &&
		nextR0 >= NEAR_R0 &&
		nextR0 < 1
	) {
		kinds.push("near");
	}
	if (input.xImpressions >= X_IMPRESSION_ALERT && !input.previous.xAlerted) {
		kinds.push("reach");
	}
	return kinds;
}

export function milestoneCopy(
	kind: NarrativeMilestone,
	title: string,
): { title: string; body: string } {
	if (kind === "near") {
		return {
			title: `${title} is trending early`,
			body: "R₀ is getting close to 1.",
		};
	}
	if (kind === "forming") {
		return {
			title: `${title} is Forming`,
			body: "R₀ crossed 1.",
		};
	}
	if (kind === "outbreak") {
		return {
			title: `${title} reached outbreak`,
			body: "R₀ crossed 2.",
		};
	}
	return {
		title: `${title} passed 50k impressions on X`,
		body: "X posts on this story have passed 50,000 impressions.",
	};
}
export function noticeKinds(input: {
	previous: { trend: NoticeTrend; band: string | null } | null;
	next: { trend: NoticeTrend; band: string | null };
}): NoticeKind[] {
	if (!input.previous) return [];
	const kinds: NoticeKind[] = [];
	if (input.previous.trend !== input.next.trend) kinds.push("trend");
	if (input.next.band === "outbreak" && input.previous.band !== "outbreak") {
		kinds.push("outbreak");
	}
	return kinds;
}

export function trendCopy(
	title: string,
	trend: NoticeTrend,
): { title: string; body: string } {
	if (trend === "up") {
		return {
			title: `${title} is moving up`,
			body: "Impressions rose since the last check.",
		};
	}
	if (trend === "down") {
		return {
			title: `${title} is moving down`,
			body: "Impressions fell since the last check.",
		};
	}
	return {
		title: `${title} is holding`,
		body: "Impressions are unchanged since the last check.",
	};
}

export function outbreakCopy(title: string): { title: string; body: string } {
	return {
		title: `${title} reached outbreak`,
		body: "This watched story crossed into outbreak.",
	};
}

export function launchCopy(names: string[]): { title: string; body: string } {
	const clean = names.map((name) => name.trim()).filter(Boolean);
	if (clean.length <= 1) {
		const name = clean[0] || "A token";
		return {
			title: `${name} just launched`,
			body: "A new token is on the launch rail.",
		};
	}
	const shown = clean.slice(0, 3).join(", ");
	const extra = clean.length > 3 ? ` and ${clean.length - 3} more` : "";
	return {
		title: `${clean.length} new launches`,
		body: `${shown}${extra}`,
	};
}

export function asTrend(value: string | null | undefined): NoticeTrend {
	if (value === "up" || value === "down" || value === "flat") return value;
	return "flat";
}
