/**
 * CoinGecko Pro onchain enrichers for the Outbreak Market Desk.
 * All calls stay server-side — the API key never reaches the browser.
 */

import { getCoinGeckoKey } from "#/modules/chain/client";
import { isLikelyRealMint } from "#/modules/index/demoLaunch";

const COINGECKO_BASE = "https://pro-api.coingecko.com/api/v3";
const HALT_STATUSES = new Set([401, 403, 429]);

export type CoinGeckoTokenInfo = {
	address: string;
	name: string | null;
	symbol: string | null;
	imageUrl: string | null;
	holdersCount: number | null;
	/** Fraction 0–1 of supply held by the top 10 wallets. */
	top10Share: number | null;
	mintAuthority: string | null;
	freezeAuthority: string | null;
	gtScore: number | null;
	fdvUsd: number | null;
	reserveUsd: number | null;
	priceChange24h: number | null;
	priceUsd: number | null;
};

export type CoinGeckoHolder = {
	address: string;
	percentage: number;
	label: string | null;
	/** Pool / AMM vault vs ordinary wallet (from CG label or pool match). */
	kind: "wallet" | "lp";
};

/** CoinGecko often tags pool vaults as "LP", "Raydium", etc. */
const LP_LABEL_RE =
	/\b(lp|pool|vault|amm|raydium|meteora|orca|pumpswap|pump\.fun|lifinity|phoenix|openbook|serum|fluxbeam|invariant)\b/i;

export function classifyHolderKind(
	label: string | null | undefined,
	address: string,
	poolAddresses?: Set<string> | null,
): "wallet" | "lp" {
	if (poolAddresses?.has(address)) return "lp";
	if (label && LP_LABEL_RE.test(label)) return "lp";
	return "wallet";
}

export type CoinGeckoCandle = {
	t: number;
	open: number;
	high: number;
	low: number;
	close: number;
	volume: number | null;
};

export type CoinGeckoMintEnrichment = {
	info: CoinGeckoTokenInfo | null;
	holders: CoinGeckoHolder[];
	candles: CoinGeckoCandle[];
};

async function withKey(): Promise<string | null> {
	const key = await getCoinGeckoKey();
	if (!key) {
		console.warn("[desk] coingecko skipped — COINGECKO_API_KEY missing");
		return null;
	}
	return key;
}

async function cgGet(
	path: string,
	key: string,
): Promise<{ ok: true; json: unknown } | { ok: false; status: number }> {
	const res = await fetch(`${COINGECKO_BASE}${path}`, {
		headers: {
			Accept: "application/json",
			"x-cg-pro-api-key": key,
		},
		signal: AbortSignal.timeout(12000),
	});
	if (!res.ok) {
		console.warn(`[desk] coingecko HTTP ${res.status} ${path.split("?")[0]}`);
		return { ok: false, status: res.status };
	}
	return { ok: true, json: await res.json() };
}

function asNum(v: unknown): number | null {
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
}

function asShare(v: unknown): number | null {
	const n = asNum(v);
	if (n == null || n < 0) return null;
	// CoinGecko top_holders uses 0–100 ("31.0041"); some fields are already 0–1.
	const frac = n > 1 ? n / 100 : n;
	return Math.min(1, frac);
}

/** Token metadata + holder concentration + mint/freeze authorities. */
export async function fetchCoinGeckoTokenInfo(
	mint: string,
): Promise<CoinGeckoTokenInfo | null> {
	if (!isLikelyRealMint(mint, "solana")) return null;
	const key = await withKey();
	if (!key) return null;
	const res = await cgGet(`/onchain/networks/solana/tokens/${mint}/info`, key);
	if (!res.ok) {
		if (HALT_STATUSES.has(res.status)) return null;
		return null;
	}
	const json = res.json as {
		data?: {
			attributes?: Record<string, unknown> | null;
		} | null;
	};
	const attrs = json.data?.attributes;
	if (!attrs) return null;
	const holders = attrs.holders as
		| {
				count?: number | string | null;
				distribution?: { top_10?: number | string | null } | null;
		  }
		| null
		| undefined;
	const priceChange = attrs.price_percent_change as
		| { h24?: number | string | null }
		| null
		| undefined;
	return {
		address: mint,
		name: attrs.name == null ? null : String(attrs.name),
		symbol: attrs.symbol == null ? null : String(attrs.symbol),
		imageUrl:
			attrs.image_url == null && attrs.image == null
				? null
				: String(attrs.image_url ?? attrs.image),
		holdersCount: asNum(holders?.count),
		top10Share: asShare(holders?.distribution?.top_10),
		mintAuthority:
			attrs.mint_authority == null ? null : String(attrs.mint_authority),
		freezeAuthority:
			attrs.freeze_authority == null ? null : String(attrs.freeze_authority),
		gtScore: asNum(attrs.gt_score ?? attrs.gt_score_raw),
		fdvUsd: asNum(attrs.fdv_usd),
		reserveUsd: asNum(attrs.total_reserve_in_usd ?? attrs.reserve_in_usd),
		priceChange24h: asNum(priceChange?.h24),
		priceUsd: asNum(attrs.price_usd),
	};
}

/** Top pool addresses for a mint (largest reserve first). */
export async function fetchCoinGeckoTopPoolAddresses(
	mint: string,
	limit = 5,
): Promise<string[]> {
	if (!isLikelyRealMint(mint, "solana")) return [];
	const key = await withKey();
	if (!key) return [];
	const rows = await listTopPools(mint, key);
	return rows.slice(0, limit).map((r) => r.address);
}

/** Top holders by balance. Solana max is 40; Desk uses 15 so LP can be split out. */
export async function fetchCoinGeckoTopHolders(
	mint: string,
	holders = 15,
	opts?: { poolAddresses?: string[] },
): Promise<CoinGeckoHolder[]> {
	if (!isLikelyRealMint(mint, "solana")) return [];
	const key = await withKey();
	if (!key) return [];
	const res = await cgGet(
		`/onchain/networks/solana/tokens/${mint}/top_holders?holders=${holders}`,
		key,
	);
	if (!res.ok) return [];
	// Current CG shape: data.attributes.holders[]
	// Legacy (unused): data[] with per-row attributes — still accepted.
	const json = res.json as {
		data?:
			| {
					attributes?: {
						holders?: Array<{
							address?: string;
							percentage?: string | number;
							label?: string | null;
						}>;
					};
			  }
			| Array<{
					attributes?: {
						address?: string;
						percentage?: string | number;
						label?: string | null;
					};
			  }>;
	};
	const rawRows: Array<{
		address?: string;
		percentage?: string | number;
		label?: string | null;
	}> = Array.isArray(json.data)
		? (json.data ?? []).map((row) => ({
				address: row.attributes?.address,
				percentage: row.attributes?.percentage,
				label: row.attributes?.label ?? null,
			}))
		: (json.data?.attributes?.holders ?? []);

	const poolSet = new Set(
		(opts?.poolAddresses ?? []).map((a) => a.trim()).filter(Boolean),
	);
	const out: CoinGeckoHolder[] = [];
	for (const row of rawRows) {
		const address = row.address;
		const pct = asShare(row.percentage);
		if (!address || pct == null) continue;
		const label = row.label ?? null;
		out.push({
			address,
			percentage: pct,
			label,
			kind: classifyHolderKind(label, address, poolSet),
		});
	}
	return out;
}

type OhlcvTimeframe = "hour" | "minute";

/**
 * OHLCV for the token (Account chart prefers 15m; Desk sparklines stay hourly).
 * Falls back to pool OHLCV when the token route is unavailable.
 */
export async function fetchCoinGeckoOhlcv(
	mint: string,
	opts?: {
		limit?: number;
		poolFallback?: boolean;
		/** hour (default) or minute — use aggregateMinutes with minute */
		timeframe?: OhlcvTimeframe;
		aggregateMinutes?: number;
	},
): Promise<CoinGeckoCandle[]> {
	if (!isLikelyRealMint(mint, "solana")) return [];
	const key = await withKey();
	if (!key) return [];
	const timeframe = opts?.timeframe ?? "hour";
	const aggregate =
		timeframe === "minute" ? Math.max(1, opts?.aggregateMinutes ?? 15) : 1;
	const limit =
		opts?.limit ?? (timeframe === "minute" ? 192 : 48); // ~48h of 15m bars
	const poolFallback = opts?.poolFallback ?? true;
	const pathTf = timeframe === "minute" ? "minute" : "hour";

	const tokenRes = await cgGet(
		`/onchain/networks/solana/tokens/${mint}/ohlcv/${pathTf}?aggregate=${aggregate}&limit=${limit}&currency=usd`,
		key,
	);
	if (tokenRes.ok) {
		const candles = parseOhlcv(tokenRes.json);
		if (candles.length) return candles;
	}

	// Desk list skips pool fallback (2nd+3rd call) so every row can sparkline.
	if (!poolFallback) {
		if (timeframe === "minute") {
			return fetchCoinGeckoOhlcv(mint, {
				limit: 48,
				poolFallback: false,
				timeframe: "hour",
			});
		}
		return [];
	}

	const pool = await topPoolAddress(mint, key);
	if (pool) {
		const poolRes = await cgGet(
			`/onchain/networks/solana/pools/${pool}/ohlcv/${pathTf}?aggregate=${aggregate}&limit=${limit}&currency=usd`,
			key,
		);
		if (poolRes.ok) {
			const poolCandles = parseOhlcv(poolRes.json);
			if (poolCandles.length) return poolCandles;
		}
	}

	// Minute unsupported / empty → hour
	if (timeframe === "minute") {
		return fetchCoinGeckoOhlcv(mint, {
			limit: 48,
			poolFallback: true,
			timeframe: "hour",
		});
	}
	return [];
}

async function listTopPools(
	mint: string,
	key: string,
): Promise<Array<{ address: string; usd: number }>> {
	const res = await cgGet(
		`/onchain/networks/solana/tokens/${mint}/pools?page=1`,
		key,
	);
	if (!res.ok) return [];
	const json = res.json as {
		data?: Array<{
			attributes?: {
				address?: string;
				reserve_in_usd?: string | number | null;
			};
		}>;
	};
	const rows: Array<{ address: string; usd: number }> = [];
	for (const pool of json.data ?? []) {
		const address = pool.attributes?.address;
		if (!address) continue;
		rows.push({
			address,
			usd: Number(pool.attributes?.reserve_in_usd ?? 0) || 0,
		});
	}
	rows.sort((a, b) => b.usd - a.usd);
	return rows;
}

async function topPoolAddress(
	mint: string,
	key: string,
): Promise<string | null> {
	const rows = await listTopPools(mint, key);
	return rows[0]?.address ?? null;
}

function parseOhlcv(json: unknown): CoinGeckoCandle[] {
	const list =
		(
			json as {
				data?: { attributes?: { ohlcv_list?: number[][] } };
			}
		)?.data?.attributes?.ohlcv_list ?? [];
	const out: CoinGeckoCandle[] = [];
	for (const row of list) {
		const t = Number(row[0]) * 1000;
		const open = Number(row[1]);
		const high = Number(row[2]);
		const low = Number(row[3]);
		const close = Number(row[4]);
		const volume = row[5] == null ? null : Number(row[5]);
		if (![t, open, high, low, close].every((n) => Number.isFinite(n) && n > 0)) {
			continue;
		}
		out.push({
			t,
			open,
			high,
			low,
			close,
			volume: volume != null && Number.isFinite(volume) ? volume : null,
		});
	}
	return out.sort((a, b) => a.t - b.t);
}

/**
 * Batch enrich Solana mints for the Desk. Sequential per mint so one Desk
 * load cannot burn the Analyst minute budget.
 */
export async function enrichSolanaMints(
	mints: string[],
	opts?: { maxMints?: number; withOhlcv?: boolean; withHolders?: boolean },
): Promise<Map<string, CoinGeckoMintEnrichment>> {
	const max = opts?.maxMints ?? 8;
	const withOhlcv = opts?.withOhlcv ?? false;
	const withHolders = opts?.withHolders ?? false;
	const unique = [
		...new Set(
			mints.map((m) => m.trim()).filter((m) => isLikelyRealMint(m, "solana")),
		),
	].slice(0, max);

	const out = new Map<string, CoinGeckoMintEnrichment>();
	for (const mint of unique) {
		const info = await fetchCoinGeckoTokenInfo(mint);
		const holders = withHolders
			? await fetchCoinGeckoTopHolders(mint, 10)
			: [];
		const candles = withOhlcv ? await fetchCoinGeckoOhlcv(mint) : [];
		out.set(mint.toLowerCase(), { info, holders, candles });
	}
	console.info(
		`[desk] coingecko enriched=${out.size}/${unique.length} holders=${withHolders} ohlcv=${withOhlcv}`,
	);
	return out;
}

/** One row from CoinGecko /coins/markets for solana-meme-coins. */
export type CoinGeckoListedMeme = {
	id: string;
	symbol: string;
	name: string;
	imageUrl: string | null;
	priceUsd: number | null;
	marketCapUsd: number | null;
	fdvUsd: number | null;
	volume24hUsd: number | null;
	priceChange24h: number | null;
	/** Solana mint when CoinGecko has platforms.solana. */
	solanaAddress: string | null;
	rank: number;
};

/**
 * Top Solana meme coins listed on CoinGecko (category solana-meme-coins).
 * One small request — Solana mints are matched later against Hastur launches
 * by ticker (markets does not return contract addresses).
 */
export async function fetchTopSolanaMemes(
	limit = 30,
): Promise<CoinGeckoListedMeme[]> {
	const key = await withKey();
	if (!key) return [];
	const res = await cgGet(
		`/coins/markets?vs_currency=usd&category=solana-meme-coins&order=market_cap_desc&per_page=${limit}&page=1&sparkline=false&price_change_percentage=24h`,
		key,
	);
	if (!res.ok) return [];
	const rows = Array.isArray(res.json) ? res.json : [];
	const out: CoinGeckoListedMeme[] = [];
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i] as Record<string, unknown>;
		const id = row.id == null ? null : String(row.id);
		if (!id) continue;
		out.push({
			id,
			symbol: String(row.symbol ?? "?").toUpperCase(),
			name: String(row.name ?? id),
			imageUrl: row.image == null ? null : String(row.image),
			priceUsd: asNum(row.current_price),
			marketCapUsd: asNum(row.market_cap),
			fdvUsd: asNum(row.fully_diluted_valuation),
			volume24hUsd: asNum(row.total_volume),
			priceChange24h: asNum(row.price_change_percentage_24h),
			solanaAddress: null,
			rank: i + 1,
		});
	}
	console.info(`[desk] coingecko top memes=${out.length}`);
	return out.slice(0, limit);
}

/** Solana mint for a CoinGecko coin id (platforms.solana). */
export async function fetchCoinGeckoSolanaAddress(
	coinId: string,
): Promise<string | null> {
	const id = coinId.trim();
	if (!id) return null;
	const key = await withKey();
	if (!key) return null;
	const res = await cgGet(
		`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`,
		key,
	);
	if (!res.ok || !res.json || typeof res.json !== "object") return null;
	const platforms = (res.json as { platforms?: Record<string, string | null> })
		.platforms;
	const sol = platforms?.solana?.trim();
	if (!sol || !isLikelyRealMint(sol, "solana")) return null;
	return sol;
}
