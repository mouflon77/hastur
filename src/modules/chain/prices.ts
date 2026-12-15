import type { Launch } from "#/data/types";
import {
	getAlchemyKey,
	robinhoodRpcUrl,
	rpcCall,
	solanaRpcUrl,
} from "#/modules/chain/client";
import { isLikelyRealMint } from "#/modules/index/demoLaunch";

export type PriceTick = {
	price_usd: number;
	mcap_usd: number | null;
	/** Pool liquidity / total reserve when the provider returns it. */
	reserve_usd?: number | null;
	/** 24h price change % when the provider returns it. */
	price_change_24h?: number | null;
};

export type DexPairQuote = {
	priceUsd?: string | number | null;
	marketCap?: number | null;
	fdv?: number | null;
	liquidity?: { usd?: number | null } | null;
	priceChange?: { h24?: number | string | null } | null;
	baseToken?: { address?: string | null } | null;
};

/** Highest-liquidity pair with a real spot price for this mint. */
export function quoteForToken(
	pairs: DexPairQuote[],
	address: string,
): PriceTick | null {
	const key = address.toLowerCase();
	let best: { tick: PriceTick; liquidity: number } | null = null;
	for (const pair of pairs) {
		if (pair.baseToken?.address?.toLowerCase() !== key) continue;
		const price = Number(pair.priceUsd);
		if (!Number.isFinite(price) || price <= 0) continue;
		const liquidity = Number(pair.liquidity?.usd) || 0;
		if (best && liquidity < best.liquidity) continue;
		const cap = Number(pair.marketCap ?? pair.fdv);
		const change = Number(pair.priceChange?.h24);
		best = {
			liquidity,
			tick: {
				price_usd: price,
				mcap_usd: Number.isFinite(cap) && cap > 0 ? cap : null,
				reserve_usd: liquidity > 0 ? liquidity : null,
				price_change_24h: Number.isFinite(change) ? change : null,
			},
		};
	}
	return best?.tick ?? null;
}

/**
 * Spot prices for tokens DexScreener already lists. One request covers 30 mints.
 * New pump coins usually have a price here before Alchemy does.
 */
function isSolanaLaunch(launch: Launch): boolean {
	return launch.chain === "solana" || launch.venue === "pumpfun";
}

export async function fetchDexTokenPrices(
	launches: Launch[],
): Promise<Map<string, PriceTick>> {
	const out = new Map<string, PriceTick>();
	const solana = launches.filter(
		(launch) =>
			isSolanaLaunch(launch) && isLikelyRealMint(launch.address, "solana"),
	);
	const chunkSize = 30;
	for (let i = 0; i < solana.length; i += chunkSize) {
		const chunk = solana.slice(i, i + chunkSize);
		try {
			const url = `https://api.dexscreener.com/latest/dex/tokens/${chunk.map((l) => l.address).join(",")}`;
			let res = await fetch(url, { signal: AbortSignal.timeout(12000) });
			if (res.status === 429) {
				await new Promise((resolve) => setTimeout(resolve, 1200));
				res = await fetch(url, { signal: AbortSignal.timeout(12000) });
			}
			if (!res.ok) {
				console.warn(`[price] dex HTTP ${res.status}`);
				continue;
			}
			const json = (await res.json()) as { pairs?: DexPairQuote[] | null };
			const pairs = json.pairs ?? [];
			for (const launch of chunk) {
				const quote = quoteForToken(pairs, launch.address);
				if (quote && !isStubPrice(launch.address, quote.price_usd)) {
					out.set(launch.id, quote);
				}
			}
		} catch {
			/* this chunk stays unpriced until the next coin run */
		}
	}
	return out;
}

/**
 * Spot price when Dex has no `priceUsd` yet. Pump coins often show up here first.
 * One request covers the coins this pass is already pricing.
 */
export async function fetchGeckoTokenPrices(
	launches: Launch[],
): Promise<Map<string, PriceTick>> {
	const out = new Map<string, PriceTick>();
	const solana = launches.filter(
		(launch) =>
			isSolanaLaunch(launch) && isLikelyRealMint(launch.address, "solana"),
	);
	const chunkSize = 30;
	for (let i = 0; i < solana.length; i += chunkSize) {
		const chunk = solana.slice(i, i + chunkSize);
		try {
			const res = await fetch(
				`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${chunk.map((launch) => launch.address).join(",")}`,
				{
					headers: { Accept: "application/json" },
					signal: AbortSignal.timeout(12000),
				},
			);
			if (!res.ok) {
				console.warn(`[price] gecko HTTP ${res.status}`);
				continue;
			}
			const json = (await res.json()) as {
				data?: Array<{
					attributes?: {
						address?: string;
						price_usd?: string;
						market_cap_usd?: string | null;
					};
				}>;
			};
			const byAddr = new Map<string, PriceTick>();
			for (const row of json.data ?? []) {
				const address = row.attributes?.address?.toLowerCase();
				const price = Number(row.attributes?.price_usd);
				if (!address || !Number.isFinite(price) || price <= 0) continue;
				const cap = Number(row.attributes?.market_cap_usd);
				byAddr.set(address, {
					price_usd: price,
					mcap_usd: Number.isFinite(cap) && cap > 0 ? cap : null,
				});
			}
			for (const launch of chunk) {
				const tick = byAddr.get(launch.address.toLowerCase());
				if (tick && !isStubPrice(launch.address, tick.price_usd)) {
					out.set(launch.id, tick);
				}
			}
		} catch {
			/* this chunk stays unpriced until the next coin run */
		}
	}
	return out;
}

type AlchemyNetwork = "solana-mainnet" | "robinhood-mainnet";

function networkFor(launch: Launch): AlchemyNetwork {
	if (launch.chain === "solana" || launch.venue === "pumpfun") {
		return "solana-mainnet";
	}
	return "robinhood-mainnet";
}

/** Alchemy Prices API with graceful empty fallback. */
export async function fetchLaunchPrice(
	launch: Launch,
): Promise<PriceTick | null> {
	const map = await fetchLaunchPrices([launch]);
	return map.get(launch.id) ?? null;
}

/**
 * Batch price lookups — one Alchemy request per network chunk instead of
 * one fetch per mint (keeps CF Worker subrequests under the invocation cap).
 */
export async function fetchLaunchPrices(
	launches: Launch[],
	chunkSize = 25,
): Promise<Map<string, PriceTick | null>> {
	const out = new Map<string, PriceTick | null>();
	if (!launches.length) return out;

	const key = await getAlchemyKey();
	if (!key) {
		console.warn("[alchemy] prices skipped — ALCHEMY_API_KEY missing");
		for (const l of launches) out.set(l.id, null);
		return out;
	}

	const byNetwork = new Map<AlchemyNetwork, Launch[]>();
	for (const l of launches) {
		const net = networkFor(l);
		const list = byNetwork.get(net) ?? [];
		list.push(l);
		byNetwork.set(net, list);
	}

	const url = `https://api.g.alchemy.com/prices/v1/${key}/tokens/by-address`;

	for (const [network, group] of byNetwork) {
		for (let i = 0; i < group.length; i += chunkSize) {
			const chunk = group.slice(i, i + chunkSize);
			try {
				const res = await fetch(url, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						addresses: chunk.map((l) => ({
							network,
							address: l.address,
						})),
					}),
					signal: AbortSignal.timeout(15000),
				});
				if (!res.ok) {
					console.warn(`[alchemy] prices HTTP ${res.status} (${network})`);
					for (const l of chunk) out.set(l.id, null);
					continue;
				}
				const json = (await res.json()) as {
					data?: Array<{
						address?: string;
						prices?: Array<{ value?: string }>;
					}>;
				};
				const byAddr = new Map<string, number>();
				for (const row of json.data ?? []) {
					const addr = row.address?.toLowerCase();
					const value = Number(row.prices?.[0]?.value);
					if (addr && Number.isFinite(value) && value > 0) {
						byAddr.set(addr, value);
					}
				}
				for (const l of chunk) {
					const value = byAddr.get(l.address.toLowerCase());
					if (value == null || isStubPrice(l.address, value)) {
						out.set(l.id, null);
					} else {
						out.set(l.id, {
							price_usd: value,
							mcap_usd: value * 1_000_000_000,
						});
					}
				}
			} catch {
				for (const l of chunk) out.set(l.id, null);
			}
		}
	}

	return out;
}

/**
 * Whole-token supply. Solana uses getTokenSupply. Robinhood Pons uses
 * totalSupply() scaled by token decimals. Missing supply stays out of the map.
 */
export async function fetchLaunchSupplies(
	launches: Launch[],
): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	const solana = launches.filter(
		(launch) => launch.chain === "solana" || launch.venue === "pumpfun",
	);
	const robinhood = launches.filter(
		(launch) => launch.chain === "robinhood" || launch.venue === "pons",
	);
	await readSolanaSupplies(solana, out);
	await readRobinhoodSupplies(robinhood, out);
	return out;
}

async function readSolanaSupplies(
	launches: Launch[],
	out: Map<string, number>,
): Promise<void> {
	if (!launches.length) return;
	const url = await solanaRpcUrl();
	if (!url) return;
	const body = launches.map((launch) => ({
		jsonrpc: "2.0",
		id: launch.id,
		method: "getTokenSupply",
		params: [launch.address],
	}));
	try {
		const res = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) return;
		const rows = (await res.json()) as Array<{
			id?: string;
			result?: {
				value?: { uiAmount?: number | null; uiAmountString?: string };
			};
		}>;
		const list = Array.isArray(rows) ? rows : [];
		for (const row of list) {
			const ui = row.result?.value?.uiAmount;
			const fromString = Number(row.result?.value?.uiAmountString);
			const supply = ui != null && ui > 0 ? ui : fromString;
			if (row.id && Number.isFinite(supply) && supply > 0)
				out.set(row.id, supply);
		}
	} catch (error) {
		console.warn(
			"[alchemy] getTokenSupply failed",
			error instanceof Error ? error.message : error,
		);
	}
}

const TOTAL_SUPPLY_SELECTOR = "0x18160ddd";

function unitsFromRaw(hex: string, decimals: number): number | null {
	try {
		const raw = BigInt(hex);
		const scale = 10n ** BigInt(Math.max(0, decimals));
		const whole = raw / scale;
		const frac = raw % scale;
		const units = Number(whole) + Number(frac) / Number(scale);
		return Number.isFinite(units) && units > 0 ? units : null;
	} catch {
		return null;
	}
}

async function readRobinhoodSupplies(
	launches: Launch[],
	out: Map<string, number>,
): Promise<void> {
	if (!launches.length) return;
	const url = await robinhoodRpcUrl();
	if (!url) return;
	const body = launches.flatMap((launch) => [
		{
			jsonrpc: "2.0",
			id: `${launch.id}:meta`,
			method: "alchemy_getTokenMetadata",
			params: [launch.address],
		},
		{
			jsonrpc: "2.0",
			id: `${launch.id}:supply`,
			method: "eth_call",
			params: [{ to: launch.address, data: TOTAL_SUPPLY_SELECTOR }, "latest"],
		},
	]);
	try {
		const res = await fetch(url, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(15000),
		});
		if (!res.ok) return;
		const rows = (await res.json()) as Array<{
			id?: string;
			result?: { decimals?: number } | string | null;
		}>;
		const byId = new Map<string, { decimals?: number } | string | null>();
		for (const row of Array.isArray(rows) ? rows : []) {
			if (row.id) byId.set(row.id, row.result ?? null);
		}
		for (const launch of launches) {
			const meta = byId.get(`${launch.id}:meta`);
			const raw = byId.get(`${launch.id}:supply`);
			const decimals =
				meta && typeof meta === "object" && typeof meta.decimals === "number"
					? meta.decimals
					: 18;
			if (typeof raw !== "string" || !raw.startsWith("0x")) continue;
			const units = unitsFromRaw(raw, decimals);
			if (units != null) out.set(launch.id, units);
		}
	} catch (error) {
		console.warn(
			"[alchemy] robinhood totalSupply failed",
			error instanceof Error ? error.message : error,
		);
	}
}

/** Old passes stored this stand-in when Alchemy had no price. It never moves, so it cannot show a drop. */
export function isStubPrice(address: string, price: number): boolean {
	const seed = [...address].reduce((n, c) => n + c.charCodeAt(0), 0);
	const stub = (seed % 900) / 1_000_000 + 0.000001;
	return Math.abs(price - stub) < 1e-12;
}

export async function pingChainRpcs(): Promise<{
	keyPresent: boolean;
	solana: boolean;
	robinhood: boolean;
}> {
	const key = await getAlchemyKey();
	if (!key) {
		return { keyPresent: false, solana: false, robinhood: false };
	}
	const sol = await solanaRpcUrl();
	const rh = await robinhoodRpcUrl();
	const [s, r] = await Promise.all([
		sol ? rpcCall<string>(sol, "getHealth", []) : Promise.resolve(null),
		rh ? rpcCall<string>(rh, "eth_blockNumber", []) : Promise.resolve(null),
	]);
	return { keyPresent: true, solana: Boolean(s), robinhood: Boolean(r) };
}
