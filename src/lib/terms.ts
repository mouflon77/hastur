import { redirect } from "@tanstack/react-router";
import type { AdminSession } from "#/data/adminTypes";

/** Bump this when members must accept the terms again. */
export const TERMS_VERSION = "2026-10-11";

export function needsTerms(
	session: Pick<AdminSession, "role" | "termsCurrent"> | null | undefined,
): boolean {
	return session?.role === "member" && session.termsCurrent !== true;
}

export function redirectUnlessTerms(
	session: Pick<AdminSession, "role" | "termsCurrent"> | null | undefined,
	next?: string,
) {
	if (!needsTerms(session)) return;
	throw redirect({
		to: "/terms",
		search: next ? { next } : {},
	});
}

/** Current member week. Starts Monday 00:01 UTC, and rolls back if that instant has not arrived. */
export function loginWeekStart(now = new Date()): string {
	const start = new Date(
		Date.UTC(
			now.getUTCFullYear(),
			now.getUTCMonth(),
			now.getUTCDate(),
			0,
			1,
			0,
			0,
		),
	);
	const sinceMonday = (now.getUTCDay() + 6) % 7;
	start.setUTCDate(start.getUTCDate() - sinceMonday);
	if (now.getTime() < start.getTime()) start.setUTCDate(start.getUTCDate() - 7);
	return start.toISOString();
}

export function formatLoginTime(iso: string): string {
	const date = new Date(iso);
	if (!Number.isFinite(date.getTime())) return iso;
	return new Intl.DateTimeFormat("en-GB", {
		timeZone: "UTC",
		weekday: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(date);
}
