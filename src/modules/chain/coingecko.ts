import type { Launch } from "#/data/types";
import { getCoinGeckoKey } from "#/modules/chain/client";
import {
	parseCoinGeckoTokenPrices,
	type CoinGeckoTick,
} from "#/modules/chain/coingeckoParse";
import { isStubPrice, type PriceTick } from "#/modules/chain/prices";
import { isLikelyRealMint } from "#/modules/index/demoLaunch";

const COINGECKO_BASE = "https://pro-api.coingecko.com/api/v3";
/** Addresses per request. Plans below Analyst cap lower, so stay at the Dex size. */
const CHUNK_SIZE = 30;
/** Cron pass sends at most this many requests, even if more coins are due. */
const MAX_REQUESTS_PER_PASS = 2;
/** Statuses and CoinGecko error codes that mean "stop for this pass". */
const HALT_STATUSES = new Set([401, 403, 429]);
const HALT_ERROR_CODES = new Set([10002, 10005, 10010, 10011]);

function isSolanaLaunch(launch: Launch): boolean {
	return launch.chain === "solana" || launch.venue === "pumpfun";
}

/** Error code from a CoinGecko error body. Only the number is read. */
async function coinGeckoErrorCode(res: Response): Promise<number | null> {
	const text = await res.text().catch(() => "");
	const match = /error_code"?\s*:\s*(\d+)/.exec(text);
	return match ? Number(match[1]) : null;
}

/**
 * Spot prices from CoinGecko Analytics for Solana mints. One request covers up
 * to 30 mints. Rate-limit and plan errors end the pass early so the
 * DexScreener, GeckoTerminal, and Alchemy fallbacks take over.
 */
export async function fetchCoinGeckoTokenPrices(
	launches: Launch[],
	opts?: { maxRequests?: number },
): Promise<Map<string, PriceTick>> {
	const out = new Map<string, PriceTick>();
	const solana = launches.filter(
		(launch) =>
			isSolanaLaunch(launch) && isLikelyRealMint(launch.address, "solana"),
	);
	if (!solana.length) return out;

	const key = await getCoinGeckoKey();
	if (!key) {
		console.warn("[price] coingecko skipped — COINGECKO_API_KEY missing");
		return out;
	}

	const maxRequests = opts?.maxRequests ?? MAX_REQUESTS_PER_PASS;
	let requests = 0;
	for (let i = 0; i < solana.length && requests < maxRequests; i += CHUNK_SIZE) {
		const chunk = solana.slice(i, i + CHUNK_SIZE);
		requests += 1;
		try {
			const url =
				`${COINGECKO_BASE}/onchain/simple/networks/solana/token_price/` +
				`${chunk.map((l) => l.address).join(",")}` +
				`?include_market_cap=true&mcap_fdv_fallback=true` +
				`&include_24hr_price_change=true&include_total_reserve_in_usd=true`;
			const res = await fetch(url, {
				headers: {
					Accept: "application/json",
					"x-cg-pro-api-key": key,
				},
				signal: AbortSignal.timeout(12000),
			});
			if (!res.ok) {
				const code = await coinGeckoErrorCode(res);
				console.warn(
					`[price] coingecko HTTP ${res.status}${code != null ? ` code ${code}` : ""}`,
				);
				if (HALT_STATUSES.has(res.status)) break;
				if (code != null && HALT_ERROR_CODES.has(code)) break;
				continue;
			}
			const parsed: Map<string, CoinGeckoTick> = parseCoinGeckoTokenPrices(
				await res.json(),
				isStubPrice,
			);
			for (const launch of chunk) {
				const tick = parsed.get(launch.address.toLowerCase());
				if (!tick) continue;
				out.set(launch.id, {
					price_usd: tick.price_usd,
					mcap_usd: tick.mcap_usd,
					reserve_usd: tick.reserve_usd,
					price_change_24h: tick.price_change_24h,
				});
			}
		} catch (error) {
			console.warn(
				"[price] coingecko failed",
				error instanceof Error ? error.message : error,
			);
		}
	}
	console.info(
		`[price] coingecko requests=${requests} priced=${out.size}/${solana.length}`,
	);
	return out;
}
