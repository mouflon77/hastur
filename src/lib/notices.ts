export type NoticeTrend = "up" | "down" | "flat";
export type NoticeKind = "trend" | "outbreak" | "launch" | "admin";

export type NoticePrefs = {
	watches: boolean;
	launches: boolean;
	messages: boolean;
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

/** First observation is stored and not announced. Later changes are. */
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
