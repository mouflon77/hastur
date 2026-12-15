import {
	lastXApiAttemptAt,
	listActiveGrokStrategies,
} from "#/data/queries/agentRuns";
import type { RawSignal } from "#/data/types";
import { extractEntities, fetchTrendSeeds } from "#/modules/ingest/trends";
import type { IngestBatch } from "#/modules/ingest/youtube";
import { getServerEnv } from "#/server/env.server";

/** Hard budget: 1 Recent Search request / hour (~720/mo). */
export const X_API_COOLDOWN_MS = 60 * 60_000;

const CRYPTO_SEEDS = [
	"meme coin",
	"pump fun",
	"viral meme",
	"solana",
	"bitcoin",
];

type Tweet = {
	id: string;
	text: string;
	created_at?: string;
	public_metrics?: {
		like_count?: number;
		retweet_count?: number;
		reply_count?: number;
		quote_count?: number;
		impression_count?: number;
	};
};

export type XIngestBatch = IngestBatch & {
	/** True when we skipped Twitter to protect the 1/hour budget. */
	skipped?: boolean;
	apiCalls?: number;
};

/**
 * X (Twitter) API v2 recent search — prefers Grok strategies, else Trends seeds.
 * Budget: **one** search request per hour unless `force` is set (manual Run now).
 * Requires X_BEARER_TOKEN with Recent Search (Basic+).
 */
export async function fetchXSignals(opts?: {
	force?: boolean;
}): Promise<XIngestBatch> {
	const token = (await getServerEnv("X_BEARER_TOKEN"))?.trim();
	if (!token) {
		return {
			signals: [],
			error: "X_BEARER_TOKEN missing on Worker",
			keyPresent: false,
			apiCalls: 0,
		};
	}

	if (!opts?.force) {
		const last = await lastXApiAttemptAt().catch(() => null);
		if (last != null) {
			const elapsed = Date.now() - last;
			if (elapsed < X_API_COOLDOWN_MS) {
				const mins = Math.max(
					1,
					Math.ceil((X_API_COOLDOWN_MS - elapsed) / 60_000),
				);
				return {
					signals: [],
					keyPresent: true,
					skipped: true,
					apiCalls: 0,
					error: `X cooldown: next call in ~${mins}m (1 search / hour)`,
				};
			}
		}
	}

	try {
		const query = await pickOneQuery();
		const r = await searchRecent(token, query);
		const signals = r.tweets
			.sort((a, b) => (b.engagement ?? 0) - (a.engagement ?? 0))
			.slice(0, 40);

		return {
			signals,
			keyPresent: true,
			apiCalls: 1,
			error: signals.length
				? undefined
				: (r.error ?? "X search returned 0 tweets (check API plan / query)"),
		};
	} catch (e) {
		return {
			signals: [],
			keyPresent: true,
			apiCalls: 1,
			error: e instanceof Error ? e.message : String(e),
		};
	}
}

/**
 * Admin / Desk: recent search for one cashtag only (`$TRUMP -is:retweet`).
 * `force` bypasses the 1/hour cooldown (manual Run now).
 */
export async function searchXForTicker(
	symbol: string,
	opts?: { force?: boolean },
): Promise<XIngestBatch> {
	const token = (await getServerEnv("X_BEARER_TOKEN"))?.trim();
	const sym = symbol.trim().replace(/^\$/, "").slice(0, 24);
	if (!token) {
		return {
			signals: [],
			error: "X_BEARER_TOKEN missing on Worker",
			keyPresent: false,
			apiCalls: 0,
		};
	}
	if (sym.length < 2) {
		return {
			signals: [],
			error: "empty ticker",
			keyPresent: true,
			apiCalls: 0,
		};
	}

	if (!opts?.force) {
		const last = await lastXApiAttemptAt().catch(() => null);
		if (last != null) {
			const elapsed = Date.now() - last;
			if (elapsed < X_API_COOLDOWN_MS) {
				const mins = Math.max(
					1,
					Math.ceil((X_API_COOLDOWN_MS - elapsed) / 60_000),
				);
				return {
					signals: [],
					keyPresent: true,
					skipped: true,
					apiCalls: 0,
					error: `X cooldown: next call in ~${mins}m (1 search / hour)`,
				};
			}
		}
	}

	try {
		const query = `$${sym} -is:retweet`.slice(0, 512);
		const r = await searchRecent(token, query);
		const signals = r.tweets
			.sort((a, b) => (b.engagement ?? 0) - (a.engagement ?? 0))
			.slice(0, 40);
		return {
			signals,
			keyPresent: true,
			apiCalls: 1,
			error: signals.length
				? undefined
				: (r.error ?? "X ticker search returned 0 tweets"),
		};
	} catch (e) {
		return {
			signals: [],
			keyPresent: true,
			apiCalls: 1,
			error: e instanceof Error ? e.message : String(e),
		};
	}
}

/** Single query only — never fan out (each query = a billable call). */
async function pickOneQuery(): Promise<string> {
	// Prefer a rotating CoinGecko top-30 Desk ticker so Outbreak Desk gets X lore.
	try {
		const { listDeskMemeSearchTargets, deskTickerXQuery } = await import(
			"#/modules/index/deskMemeSearch"
		);
		const targets = await listDeskMemeSearchTargets();
		const deskQuery = deskTickerXQuery(targets);
		if (deskQuery) return deskQuery;
	} catch {
		/* fall through to grok / trends */
	}

	const grok = await listActiveGrokStrategies().catch(() => []);
	const grokQuery = grok.map((s) => s.query).find((q) => q.trim().length > 2);
	if (grokQuery) return grokQuery.slice(0, 512);

	const trends = await fetchTrendSeeds().catch(() => [] as string[]);
	const seeds = [...trends.slice(0, 2), ...CRYPTO_SEEDS].slice(0, 2);
	const or = seeds.map((s) => `"${s.replace(/"/g, "")}"`).join(" OR ");
	return `(${or}) -is:retweet lang:en`;
}

async function searchRecent(
	token: string,
	query: string,
): Promise<{ tweets: RawSignal[]; error?: string }> {
	const url = new URL("https://api.twitter.com/2/tweets/search/recent");
	url.searchParams.set("query", query.slice(0, 512));
	url.searchParams.set("max_results", "25");
	url.searchParams.set(
		"tweet.fields",
		"created_at,public_metrics,entities,lang",
	);

	const res = await fetch(url, {
		headers: { Authorization: `Bearer ${token}` },
		signal: AbortSignal.timeout(15000),
	});
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		return {
			tweets: [],
			error: `X ${res.status}: ${body.slice(0, 280)}`,
		};
	}
	const json = (await res.json()) as {
		data?: Tweet[];
		title?: string;
		detail?: string;
	};
	if (!json.data?.length) {
		return {
			tweets: [],
			error: json.detail || json.title || undefined,
		};
	}
	return { tweets: mapTweets(json.data) };
}

function mapTweets(tweets: Tweet[]): RawSignal[] {
	return tweets.map((t) => {
		const m = t.public_metrics;
		const engagement =
			(m?.like_count ?? 0) +
			(m?.retweet_count ?? 0) * 3 +
			(m?.quote_count ?? 0) * 2 +
			(m?.reply_count ?? 0);
		const impressions = m?.impression_count;
		return {
			source: "x" as const,
			source_id: t.id,
			body: t.text,
			url: `https://x.com/i/web/status/${t.id}`,
			entities: extractEntities(t.text),
			engagement,
			impression_count:
				typeof impressions === "number" && Number.isFinite(impressions)
					? Math.round(impressions)
					: null,
			occurred_at: t.created_at ?? new Date().toISOString(),
		};
	});
}
