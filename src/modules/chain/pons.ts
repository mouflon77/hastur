import type { RawLaunch } from "#/data/types";
import {
	PONS_V1_FACTORY,
	PONS_V1_TOKEN_LAUNCHED,
	PONS_V2_FACTORY,
	PONS_V2_POOL_GRADUATED,
	PONS_V2_TOKEN_LAUNCHED,
	robinhoodRpcUrl,
	rpcCall,
} from "#/modules/chain/client";
import { type DexPairQuote, quoteForToken } from "#/modules/chain/prices";

type Log = {
	address: string;
	topics: string[];
	data: string;
	blockNumber: string;
	transactionHash: string;
};

type DexPair = DexPairQuote & {
	chainId?: string;
	pairCreatedAt?: number;
	url?: string;
	baseToken?: { address?: string; name?: string; symbol?: string };
};

function topicAddress(topic: string): string {
	return `0x${topic.slice(-40)}`;
}

/**
 * Recent Pons / Robinhood launches.
 * Primary: DexScreener (free, shows live RH tokens).
 * Fallback: Alchemy eth_getLogs on Pons factories.
 */
export async function fetchPonsLaunches(
	lookbackBlocks = 12_000,
): Promise<RawLaunch[]> {
	const fromDex = await fetchPonsFromDex(40).catch(() => [] as RawLaunch[]);
	if (fromDex.length) return fromDex;
	return fetchPonsFromAlchemy(lookbackBlocks).catch(() => [] as RawLaunch[]);
}

async function fetchPonsFromDex(limit: number): Promise<RawLaunch[]> {
	const profileRes = await fetch(
		"https://api.dexscreener.com/token-profiles/latest/v1",
		{ signal: AbortSignal.timeout(12000) },
	);
	if (!profileRes.ok) return [];
	const profiles = (await profileRes.json()) as Array<{
		chainId?: string;
		tokenAddress?: string;
	}>;
	const addrs = [
		...new Set(
			(profiles ?? [])
				.filter((p) => p.chainId === "robinhood" && p.tokenAddress)
				.map((p) => p.tokenAddress!),
		),
	].slice(0, limit);

	if (!addrs.length) return [];

	const byAddr = new Map<string, RawLaunch>();
	const chunkSize = 20;
	for (let i = 0; i < addrs.length; i += chunkSize) {
		const chunk = addrs.slice(i, i + chunkSize);
		const res = await fetch(
			`https://api.dexscreener.com/latest/dex/tokens/${chunk.join(",")}`,
			{ signal: AbortSignal.timeout(15000) },
		);
		if (!res.ok) continue;
		const json = (await res.json()) as { pairs?: DexPair[] | null };
		for (const pair of json.pairs ?? []) {
			if (pair.chainId && pair.chainId !== "robinhood") continue;
			const base = pair.baseToken;
			if (!base?.address) continue;
			const key = base.address.toLowerCase();
			const quote = quoteForToken([pair], base.address);
			const existing = byAddr.get(key);
			if (existing) {
				if (quote && existing.price_usd == null) {
					existing.price_usd = quote.price_usd;
					existing.mcap_usd = quote.mcap_usd;
				}
				continue;
			}
			byAddr.set(key, {
				venue: "pons",
				chain: "robinhood",
				address: base.address,
				name: (
					base.name ||
					base.symbol ||
					`Pons ${base.address.slice(2, 6)}`
				).slice(0, 64),
				symbol: (base.symbol || base.name || base.address.slice(2, 6))
					.toUpperCase()
					.slice(0, 16),
				uri: pair.url ?? null,
				launched_at: pair.pairCreatedAt
					? new Date(pair.pairCreatedAt).toISOString()
					: new Date().toISOString(),
				lifecycle_stage: "launched",
				price_usd: quote?.price_usd ?? null,
				mcap_usd: quote?.mcap_usd ?? null,
			});
		}
	}

	// Profiles without pairs yet — still index; enrich will fill ticker later.
	for (const addr of addrs) {
		const key = addr.toLowerCase();
		if (byAddr.has(key)) continue;
		byAddr.set(key, {
			venue: "pons",
			chain: "robinhood",
			address: addr,
			name: `Pons ${addr.slice(2, 6)}`,
			symbol: addr.slice(2, 6).toUpperCase(),
			uri: null,
			launched_at: new Date().toISOString(),
			lifecycle_stage: "launched",
		});
	}

	const list = [...byAddr.values()].sort(
		(a, b) =>
			new Date(b.launched_at).getTime() - new Date(a.launched_at).getTime(),
	);
	return list.slice(0, limit);
}

async function fetchPonsFromAlchemy(
	lookbackBlocks: number,
): Promise<RawLaunch[]> {
	const url = await robinhoodRpcUrl();
	if (!url) return [];
	const latest = await getBlockNumber(url);
	if (latest == null) return [];

	const from = lookbackStart(latest, lookbackBlocks);
	const v1 = await getLogsRanged(
		url,
		PONS_V1_FACTORY,
		PONS_V1_TOKEN_LAUNCHED,
		from,
		latest,
	);
	const v2 = await getLogsRanged(
		url,
		PONS_V2_FACTORY,
		PONS_V2_TOKEN_LAUNCHED,
		from,
		latest,
	);
	const logs = [...v1, ...v2];

	const out: RawLaunch[] = [];
	for (const log of logs.slice(-40)) {
		const token = topicAddress(log.topics[1] ?? "0x0");
		if (token === "0x0000000000000000000000000000000000000000") continue;
		const meta = await tokenMeta(url, token);
		out.push({
			venue: "pons",
			chain: "robinhood",
			address: token,
			name: meta.name,
			symbol: meta.symbol,
			uri: null,
			launched_at: new Date().toISOString(),
			lifecycle_stage: "launched",
		});
	}
	return out;
}

async function getBlockNumber(url: string): Promise<number | null> {
	const hex = await rpcCall<string>(url, "eth_blockNumber", []);
	if (!hex) return null;
	return Number.parseInt(hex, 16);
}

/**
 * Alchemy free tier on Robinhood: eth_getLogs may span at most 10 blocks
 * (toBlock - fromBlock <= 9). A 2-minute cron only needs a short lookback,
 * and each call is paced so the app stays under its compute-units-per-second cap.
 */
const LOG_CHUNK_BLOCKS = 10;
const FREE_TIER_LOOKBACK = 80;

function lookbackStart(latest: number, requested: number): number {
	const span = Math.min(
		Math.max(requested, LOG_CHUNK_BLOCKS),
		FREE_TIER_LOOKBACK,
	);
	return Math.max(0, latest - span);
}

async function getLogs(
	url: string,
	address: string,
	topic0: string,
	fromBlock: number,
	toBlock: number,
): Promise<Log[]> {
	const result = await rpcCall<Log[]>(url, "eth_getLogs", [
		{
			address,
			topics: [topic0],
			fromBlock: `0x${fromBlock.toString(16)}`,
			toBlock: `0x${toBlock.toString(16)}`,
		},
	]);
	return result ?? [];
}

async function getLogsRanged(
	url: string,
	address: string,
	topic0: string,
	fromBlock: number,
	toBlock: number,
): Promise<Log[]> {
	if (toBlock < fromBlock) return [];
	const logs: Log[] = [];
	for (let start = fromBlock; start <= toBlock; start += LOG_CHUNK_BLOCKS) {
		const end = Math.min(toBlock, start + LOG_CHUNK_BLOCKS - 1);
		const chunk = await getLogs(url, address, topic0, start, end);
		logs.push(...chunk);
	}
	return logs;
}

async function tokenMeta(
	url: string,
	token: string,
): Promise<{ name: string; symbol: string }> {
	const meta = await rpcCall<{ name?: string; symbol?: string } | null>(
		url,
		"alchemy_getTokenMetadata",
		[token],
	);
	if (meta?.name || meta?.symbol) {
		return {
			name: meta.name || `Pons ${token.slice(2, 6)}`,
			symbol: (meta.symbol || token.slice(2, 6)).toUpperCase(),
		};
	}
	return {
		name: `Pons ${token.slice(2, 6)}`,
		symbol: token.slice(2, 6).toUpperCase(),
	};
}

export async function fetchPonsGraduations(
	lookbackBlocks = 12_000,
): Promise<string[]> {
	const url = await robinhoodRpcUrl();
	if (!url) return [];
	const latest = await getBlockNumber(url);
	if (latest == null) return [];
	const from = lookbackStart(latest, lookbackBlocks);
	const logs = await getLogsRanged(
		url,
		PONS_V2_FACTORY,
		PONS_V2_POOL_GRADUATED,
		from,
		latest,
	);
	return logs
		.map((l) => topicAddress(l.topics[1] ?? "0x0"))
		.filter((a) => a !== "0x0000000000000000000000000000000000000000");
}
