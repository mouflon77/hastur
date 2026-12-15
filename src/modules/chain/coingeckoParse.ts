/**
 * Pure parser for CoinGecko Analytics onchain token prices.
 * No app imports on purpose: the unit test runs under plain Node.
 */

export type CoinGeckoTick = {
	price_usd: number;
	mcap_usd: number | null;
	reserve_usd: number | null;
	price_change_24h: number | null;
};

/** Shape of GET /onchain/simple/networks/solana/token_price/{addresses}. */
export type CoinGeckoSimplePriceResponse = {
	data?: {
		attributes?: {
			token_prices?: Record<string, string | null> | null;
			market_cap_usd?: Record<string, string | null> | null;
			total_reserve_in_usd?: Record<string, string | null> | null;
			h24_price_change_percentage?: Record<string, string | null> | null;
		} | null;
	} | null;
};

function positiveNum(raw: string | null | undefined): number | null {
	if (raw == null) return null;
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? n : null;
}

function finiteNum(raw: string | null | undefined): number | null {
	if (raw == null) return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n : null;
}

/**
 * Keys are lowercased mint addresses, matching the other price parsers.
 * Null, zero, non-numeric, and stub prices are dropped. A missing market cap
 * becomes null rather than dropping the whole tick.
 */
export function parseCoinGeckoTokenPrices(
	json: unknown,
	isStub: (address: string, price: number) => boolean,
): Map<string, CoinGeckoTick> {
	const out = new Map<string, CoinGeckoTick>();
	const attrs = (json as CoinGeckoSimplePriceResponse | null)?.data?.attributes;
	const prices = attrs?.token_prices;
	if (!prices || typeof prices !== "object") return out;
	const caps = attrs?.market_cap_usd ?? {};
	const reserves = attrs?.total_reserve_in_usd ?? {};
	const changes = attrs?.h24_price_change_percentage ?? {};
	for (const [rawAddress, rawPrice] of Object.entries(prices)) {
		if (rawPrice == null) continue;
		const price = Number(rawPrice);
		if (!Number.isFinite(price) || price <= 0) continue;
		if (isStub(rawAddress, price)) continue;
		out.set(rawAddress.toLowerCase(), {
			price_usd: price,
			mcap_usd: positiveNum(caps[rawAddress] ?? null),
			reserve_usd: positiveNum(reserves[rawAddress] ?? null),
			price_change_24h: finiteNum(changes[rawAddress] ?? null),
		});
	}
	return out;
}
