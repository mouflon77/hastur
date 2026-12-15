/**
 * Live source search for CoinGecko top-30 Desk tickers.
 * Rotates a small budget each score-cron pass so we cover the board without
 * blowing Worker CPU or API quotas.
 */
import { dbFirst, getDb } from "#/data/db";
import type { RawSignal } from "#/data/types";
import { uniqueStories } from "#/lib/storyLinks";
import { fetchTopSolanaMemes } from "#/modules/chain/coingeckoEnrich";
import {
	searchNewsForTicker,
	searchRedditForTicker,
} from "#/modules/ingest/news";
import { searchYouTubeForTicker } from "#/modules/ingest/youtube";

export type DeskMemeSearchTarget = {
	symbol: string;
	name: string;
};

export type DeskMemeSearchResult = {
	signals: RawSignal[];
	news: number;
	reddit: number;
	youtube: number;
	tickers: string[];
};

const NEWS_PER_PASS = 2;
const REDDIT_PER_PASS = 1;
const YOUTUBE_PER_PASS = 1;
const SNAPSHOT_ID = "outbreak_desk";

/** Prefer cached Desk snapshot; refresh from CoinGecko if empty. */
export async function listDeskMemeSearchTargets(): Promise<
	DeskMemeSearchTarget[]
> {
	const db = await getDb();
	if (db) {
		const row = await dbFirst<{ payload_json: string }>(
			db,
			`SELECT payload_json FROM outbreak_desk_snapshots WHERE id = ?`,
			[SNAPSHOT_ID],
		);
		if (row?.payload_json) {
			try {
				const parsed = JSON.parse(row.payload_json) as {
					memes?: Array<{ symbol?: string; name?: string }>;
				};
				const fromSnap = (parsed.memes ?? [])
					.map((m) => ({
						symbol: String(m.symbol ?? "")
							.replace(/^\$/, "")
							.toUpperCase(),
						name: String(m.name ?? ""),
					}))
					.filter((m) => m.symbol.length >= 2);
				if (fromSnap.length) return fromSnap.slice(0, 30);
			} catch {
				/* fall through */
			}
		}
	}
	const memes = await fetchTopSolanaMemes(30);
	return memes.map((m) => ({
		symbol: m.symbol.replace(/^\$/, "").toUpperCase(),
		name: m.name,
	}));
}

/** Round-robin slice so every top-30 ticker gets searched over ~2–3 hours. */
export function rotateDeskTargets(
	targets: DeskMemeSearchTarget[],
	count: number,
	nowMs = Date.now(),
): DeskMemeSearchTarget[] {
	if (!targets.length || count <= 0) return [];
	const epoch = Math.floor(nowMs / (10 * 60_000));
	const start = epoch % targets.length;
	const out: DeskMemeSearchTarget[] = [];
	for (let i = 0; i < Math.min(count, targets.length); i++) {
		out.push(targets[(start + i) % targets.length]!);
	}
	return out;
}

/**
 * Live news + Reddit + YouTube for a rotating slice of Desk tickers.
 * X stays on the posts cron (1 search/hour) via pickOneQuery rotation.
 */
export async function fetchDeskMemeSourceSignals(
	targets: DeskMemeSearchTarget[],
	nowMs = Date.now(),
): Promise<DeskMemeSearchResult> {
	const newsTargets = rotateDeskTargets(targets, NEWS_PER_PASS, nowMs);
	const redditTargets = rotateDeskTargets(
		targets,
		REDDIT_PER_PASS,
		nowMs + 60_000,
	);
	const youtubeTargets = rotateDeskTargets(
		targets,
		YOUTUBE_PER_PASS,
		nowMs + 120_000,
	);

	const newsBatches = await Promise.all(
		newsTargets.map((t) =>
			searchNewsForTicker(t.symbol, t.name).catch(() => [] as RawSignal[]),
		),
	);
	const redditBatches = await Promise.all(
		redditTargets.map((t) =>
			searchRedditForTicker(t.symbol).catch(() => [] as RawSignal[]),
		),
	);
	const youtubeBatches = await Promise.all(
		youtubeTargets.map((t) =>
			searchYouTubeForTicker(t.symbol, 5)
				.then((b) => b.signals)
				.catch(() => [] as RawSignal[]),
		),
	);

	const news = newsBatches.flat();
	const reddit = redditBatches.flat();
	const youtube = youtubeBatches.flat();
	const signals = uniqueStories([...news, ...reddit, ...youtube]);
	const tickers = [
		...new Set(
			[...newsTargets, ...redditTargets, ...youtubeTargets].map((t) =>
				t.symbol.toUpperCase(),
			),
		),
	];

	console.info(
		`[desk-search] tickers=${tickers.join(",")} news=${news.length} reddit=${reddit.length} youtube=${youtube.length}`,
	);

	return {
		signals,
		news: news.length,
		reddit: reddit.length,
		youtube: youtube.length,
		tickers,
	};
}

/** Build an X recent-search query for one rotating Desk ticker (cashtag only). */
export function deskTickerXQuery(
	targets: DeskMemeSearchTarget[],
	nowMs = Date.now(),
): string | null {
	const [target] = rotateDeskTargets(targets, 1, nowMs);
	if (!target) return null;
	const sym = target.symbol.replace(/^\$/, "").slice(0, 24);
	if (sym.length < 2) return null;
	// Exact token cashtag — same idea as X Latest for $TRUMP, no topic OR-wideners.
	return `$${sym} -is:retweet`.slice(0, 512);
}

export type DeskTickerTractionResult = {
	ok: boolean;
	symbol: string;
	name: string;
	fetched: number;
	saved: number;
	narratives: number;
	news: number;
	reddit: number;
	youtube: number;
	x: number;
	xSkipped: boolean;
	xError: string | null;
	error: string | null;
};

/**
 * Admin quick fill: cashtag-only search across news / Reddit / YouTube (+ optional X)
 * for one CoinGecko top-30 token, then ingest and refresh the Desk snapshot.
 */
export async function runDeskTickerTraction(
	symbol: string,
	opts?: { includeX?: boolean; forceX?: boolean },
): Promise<DeskTickerTractionResult> {
	const sym = symbol.trim().replace(/^\$/, "").toUpperCase();
	const empty = (error: string): DeskTickerTractionResult => ({
		ok: false,
		symbol: sym || symbol,
		name: "",
		fetched: 0,
		saved: 0,
		narratives: 0,
		news: 0,
		reddit: 0,
		youtube: 0,
		x: 0,
		xSkipped: false,
		xError: null,
		error,
	});
	if (sym.length < 2) return empty("Pick a token symbol");

	const targets = await listDeskMemeSearchTargets();
	const target =
		targets.find((t) => t.symbol.toUpperCase() === sym) ?? {
			symbol: sym,
			name: sym,
		};

	const includeX = opts?.includeX !== false;
	const [news, reddit, youtubeBatch, xBatch] = await Promise.all([
		searchNewsForTicker(target.symbol).catch(() => [] as RawSignal[]),
		searchRedditForTicker(target.symbol).catch(() => [] as RawSignal[]),
		searchYouTubeForTicker(target.symbol, 8).catch(() => ({
			signals: [] as RawSignal[],
		})),
		includeX
			? import("#/modules/ingest/x").then((m) =>
					m.searchXForTicker(target.symbol, {
						force: opts?.forceX ?? true,
					}),
				)
			: Promise.resolve({
					signals: [] as RawSignal[],
					skipped: false,
					error: null as string | null | undefined,
					apiCalls: 0,
				}),
	]);

	const youtube = youtubeBatch.signals ?? [];
	const xSignals = xBatch.signals ?? [];
	const signals = uniqueStories([...news, ...reddit, ...youtube, ...xSignals]);

	const { evaluateLore } = await import("#/modules/index/lore");
	const {
		ensureDeskTickerNarrative,
		upsertSignals,
		rematchNarrativesByIds,
	} = await import("#/modules/index/upsert");
	const { getOutbreakDesk } = await import("#/data/queries/outbreakDesk");

	const safe = signals.filter((s) =>
		evaluateLore({
			title: "",
			body: s.body,
			entities: s.entities,
			engagement: s.engagement,
			source: s.source,
		}).safe,
	);

	let saved = 0;
	let narratives = 0;
	const narrativeIds: string[] = [];
	if (safe.length) {
		const savedSignals = await upsertSignals(safe);
		saved = savedSignals.length;
		if (savedSignals.length) {
			const deskCard = await ensureDeskTickerNarrative({
				symbol: target.symbol,
				name: target.name,
				signals: savedSignals,
			});
			if (deskCard.narrativeId) {
				narratives = 1;
				narrativeIds.push(deskCard.narrativeId);
			}
		}
	}

	if (narrativeIds.length) {
		await rematchNarrativesByIds(narrativeIds).catch(() => 0);
	}

	await getOutbreakDesk({ forceRefresh: true }).catch(() => null);

	return {
		ok: true,
		symbol: target.symbol,
		name: target.name,
		fetched: signals.length,
		saved,
		narratives,
		news: news.length,
		reddit: reddit.length,
		youtube: youtube.length,
		x: xSignals.length,
		xSkipped: Boolean(
			"skipped" in xBatch ? xBatch.skipped : false,
		),
		xError:
			includeX && "error" in xBatch && xBatch.error
				? String(xBatch.error)
				: null,
		error: null,
	};
}
