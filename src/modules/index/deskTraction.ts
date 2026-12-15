/**
 * 24h Pulse-ingested traction for CoinGecko top-30 Desk memes.
 * Uses signals already in D1 — no live web search on the Worker path.
 */
import { dbAll, getDb } from "#/data/db";
import { mapSignal } from "#/data/rows";
import type { NarrativeCard, Signal } from "#/data/types";
import {
	DESK_NEW_WINDOW_MS,
	DESK_TRACTION_WINDOW_MS,
	emptyTraction,
	type OutbreakDeskTraction,
	type OutbreakDeskTractionPoint,
} from "#/lib/outbreakDesk";

const RECENT_SIGNAL_LIMIT = 800;

export async function loadDeskWindowSignals(
	now = Date.now(),
): Promise<Signal[]> {
	const db = await getDb();
	if (!db) return [];
	const since = new Date(now - DESK_TRACTION_WINDOW_MS).toISOString();
	const rows = await dbAll(
		db,
		`SELECT * FROM signals
     WHERE occurred_at >= ?
     ORDER BY occurred_at DESC
     LIMIT ?`,
		[since, RECENT_SIGNAL_LIMIT],
	);
	return rows.map(mapSignal);
}

/** Match ticker / $ticker / coin name against body + entities. */
export function signalsForTicker(
	signals: Signal[],
	symbol: string,
	name: string,
): Signal[] {
	const sym = symbol.trim().toLowerCase();
	if (sym.length < 2) return [];
	const nameNeedle = name.trim().toLowerCase();
	const useName = nameNeedle.length >= 4 && nameNeedle !== sym;
	return signals.filter((s) => {
		const body = s.body.toLowerCase();
		const ents = s.entities.map((e) => e.toLowerCase());
		if (
			ents.some(
				(e) =>
					e === sym ||
					e === `$${sym}` ||
					e.includes(`$${sym}`) ||
					e === nameNeedle,
			)
		) {
			return true;
		}
		if (body.includes(`$${sym}`)) return true;
		// Word-ish boundary for bare ticker (avoid matching inside longer words).
		const bare = new RegExp(
			`(^|[^a-z0-9])${escapeReg(sym)}([^a-z0-9]|$)`,
			"i",
		);
		if (bare.test(body)) return true;
		if (useName && body.includes(nameNeedle)) return true;
		return false;
	});
}

function escapeReg(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function hourlyMentionSeries(
	signals: Signal[],
	now = Date.now(),
): OutbreakDeskTractionPoint[] {
	const start = now - DESK_TRACTION_WINDOW_MS;
	const step = 3600_000;
	const buckets = new Map<number, number>();
	for (let t = Math.floor(start / step) * step; t <= now; t += step) {
		buckets.set(t, 0);
	}
	for (const signal of signals) {
		const ms = Date.parse(signal.occurred_at);
		if (!Number.isFinite(ms) || ms < start) continue;
		const b = Math.floor(ms / step) * step;
		buckets.set(
			b,
			(buckets.get(b) ?? 0) + Math.max(1, Number(signal.engagement) || 1),
		);
	}
	return [...buckets.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([t, mentions]) => ({ t, mentions }));
}

export function isNarrativeNew(
	narrative: NarrativeCard | null,
	now = Date.now(),
): boolean {
	if (!narrative) return false;
	const created = Date.parse(narrative.created_at);
	if (Number.isFinite(created) && now - created <= DESK_NEW_WINDOW_MS) {
		return true;
	}
	const peakAt = narrative.r0_peak_at
		? Date.parse(narrative.r0_peak_at)
		: NaN;
	if (Number.isFinite(peakAt) && now - peakAt <= DESK_NEW_WINDOW_MS) {
		return true;
	}
	return false;
}

export function buildMemeTraction(opts: {
	signals: Signal[];
	symbol: string;
	name: string;
	narrative: NarrativeCard | null;
	now?: number;
}): OutbreakDeskTraction {
	const now = opts.now ?? Date.now();
	const hits = signalsForTicker(opts.signals, opts.symbol, opts.name);
	const narrative = opts.narrative;
	if (!hits.length && !narrative) return emptyTraction();
	return {
		windowHours: 24,
		postCount: hits.length,
		mentionSeries: hourlyMentionSeries(hits, now),
		r0Now: narrative?.r0 ?? null,
		r0Peak: narrative?.r0_peak ?? narrative?.r0 ?? null,
		band: narrative?.sentiment_band ?? null,
		isNew: isNarrativeNew(narrative, now),
		firstSeenAt: narrative?.created_at ?? hits[hits.length - 1]?.occurred_at ?? null,
	};
}
