import type { RawLaunch } from "#/data/types";
import { PUMPFUN_PROGRAM, rpcCall, solanaRpcUrl } from "#/modules/chain/client";
import { type DexPairQuote, quoteForToken } from "#/modules/chain/prices";

type SignatureInfo = { signature: string; blockTime?: number | null };
type Tx = {
	blockTime?: number | null;
	meta?: {
		logMessages?: string[] | null;
		err?: unknown;
		loadedAddresses?: {
			writable?: string[] | null;
			readonly?: string[] | null;
		} | null;
	};
	transaction?: {
		message?: {
			accountKeys?: Array<string | { pubkey: string }>;
			staticAccountKeys?: string[];
		};
	};
};

/** v0 and v1 versioned transactions. 0 rejects the version-1 creates in the logs. */
const TX_READ = {
	encoding: "jsonParsed" as const,
	maxSupportedTransactionVersion: 1,
	commitment: "confirmed" as const,
};

type DexPair = DexPairQuote & {
	chainId?: string;
	dexId?: string;
	pairCreatedAt?: number;
	url?: string;
	baseToken?: { address?: string; name?: string; symbol?: string };
	quoteToken?: { address?: string; name?: string; symbol?: string };
};

function pubkeyOf(k: string | { pubkey: string }) {
	return typeof k === "string" ? k : k.pubkey;
}

function accountKeysOf(tx: Tx): string[] {
	const message = tx.transaction?.message;
	const direct = (message?.accountKeys ?? []).map(pubkeyOf).filter(Boolean);
	if (direct.length) return direct;
	const loaded = tx.meta?.loadedAddresses;
	return [
		...(message?.staticAccountKeys ?? []),
		...(loaded?.writable ?? []),
		...(loaded?.readonly ?? []),
	];
}

/**
 * Recent pump.fun launches.
 * Primary: DexScreener (free, actually returns Creates / new pairs).
 * Fallback: Alchemy program signatures filtered for Create / CreateV2.
 *
 * Why Alchemy alone fails: getSignaturesForAddress on the pump program is ~99%
 * Buy/Sell traffic — Create txs are rare in the last 25 signatures.
 */
export async function fetchPumpfunLaunches(limit = 40): Promise<RawLaunch[]> {
	const fromDex = await fetchPumpfunFromDex(limit).catch(
		() => [] as RawLaunch[],
	);
	if (fromDex.length) return fromDex;
	return fetchPumpfunFromAlchemy(limit).catch(() => [] as RawLaunch[]);
}

async function fetchPumpfunFromDex(limit: number): Promise<RawLaunch[]> {
	const profileRes = await fetch(
		"https://api.dexscreener.com/token-profiles/latest/v1",
		{ signal: AbortSignal.timeout(12000) },
	);
	if (!profileRes.ok) return [];
	const profiles = (await profileRes.json()) as Array<{
		chainId?: string;
		tokenAddress?: string;
	}>;
	const solAddrs = [
		...new Set(
			(profiles ?? [])
				.filter((p) => p.chainId === "solana" && p.tokenAddress)
				.map((p) => p.tokenAddress!),
		),
	].slice(0, Math.min(30, limit));

	// Also pull boosted / trending Solana so we don't depend only on profiles.
	const boostRes = await fetch(
		"https://api.dexscreener.com/token-boosts/latest/v1",
		{ signal: AbortSignal.timeout(12000) },
	).catch(() => null);
	if (boostRes?.ok) {
		const boosts = (await boostRes.json()) as Array<{
			chainId?: string;
			tokenAddress?: string;
		}>;
		for (const b of boosts ?? []) {
			if (
				b.chainId === "solana" &&
				b.tokenAddress &&
				!solAddrs.includes(b.tokenAddress)
			) {
				solAddrs.push(b.tokenAddress);
			}
			if (solAddrs.length >= 30) break;
		}
	}

	if (!solAddrs.length) return [];

	const byMint = new Map<string, RawLaunch>();
	const chunkSize = 20;
	for (let i = 0; i < solAddrs.length; i += chunkSize) {
		const chunk = solAddrs.slice(i, i + chunkSize);
		const res = await fetch(
			`https://api.dexscreener.com/latest/dex/tokens/${chunk.join(",")}`,
			{ signal: AbortSignal.timeout(15000) },
		);
		if (!res.ok) continue;
		const json = (await res.json()) as { pairs?: DexPair[] | null };
		for (const pair of json.pairs ?? []) {
			if (pair.chainId && pair.chainId !== "solana") continue;
			const base = pair.baseToken;
			if (!base?.address) continue;
			const dex = (pair.dexId ?? "").toLowerCase();
			const isPump =
				dex.includes("pump") || base.address.toLowerCase().endsWith("pump");
			if (!isPump) continue;
			const key = base.address.toLowerCase();
			const quote = quoteForToken([pair], base.address);
			const existing = byMint.get(key);
			if (existing) {
				if (quote && existing.price_usd == null) {
					existing.price_usd = quote.price_usd;
					existing.mcap_usd = quote.mcap_usd;
				}
				continue;
			}
			byMint.set(key, {
				venue: "pumpfun",
				chain: "solana",
				address: base.address,
				name: (
					base.name ||
					base.symbol ||
					`Pump ${base.address.slice(0, 4)}`
				).slice(0, 64),
				symbol: (base.symbol || base.name || base.address.slice(0, 4))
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

	return [...byMint.values()]
		.sort(
			(a, b) =>
				new Date(b.launched_at).getTime() - new Date(a.launched_at).getTime(),
		)
		.slice(0, limit);
}

async function fetchPumpfunFromAlchemy(limit: number): Promise<RawLaunch[]> {
	const url = await solanaRpcUrl();
	if (!url) return [];

	// Scan deeper — Creates are sparse among Buy/Sell spam.
	const sigs = await rpcCall<SignatureInfo[]>(url, "getSignaturesForAddress", [
		PUMPFUN_PROGRAM,
		{ limit: Math.min(100, Math.max(40, limit * 4)) },
	]);
	if (!sigs?.length) return [];

	const launches: RawLaunch[] = [];
	const seen = new Set<string>();
	for (const s of sigs) {
		if (launches.length >= limit) break;
		const tx = await rpcCall<Tx>(url, "getTransaction", [s.signature, TX_READ]);
		if (!tx || tx.meta?.err) continue;
		const decoded = decodeCreate(tx);
		if (!decoded) continue;
		const key = decoded.address.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		launches.push(decoded);
	}
	return launches;
}

/** Best-effort decode of pump.fun Create / CreateV2 from logs. */
function decodeCreate(tx: Tx): RawLaunch | null {
	const logs = tx.meta?.logMessages ?? [];
	const join = logs.join("\n");
	const isCreate =
		/Instruction:\s*Create(V2)?\b/i.test(join) ||
		/Instruction:\s*create_v2\b/i.test(join);
	if (!isCreate) return null;

	const keys = accountKeysOf(tx);
	// Create account layout: mint is typically the first writable non-program key.
	// Prefer addresses that look like pump mints (suffix "pump") when present.
	const mint =
		keys.find((k) => k.toLowerCase().endsWith("pump")) ??
		keys.find((k) => k !== PUMPFUN_PROGRAM && k.length >= 32) ??
		null;
	if (!mint || mint === PUMPFUN_PROGRAM) return null;

	let name = `Pump ${mint.slice(0, 4)}`;
	let symbol = mint.slice(0, 4).toUpperCase();
	let uri: string | null = null;

	for (const line of logs) {
		const nameMatch = line.match(/name[:\s]+["']?([^"'\n,]+)/i);
		const symMatch = line.match(/symbol[:\s]+["']?([^"'\n,]+)/i);
		const uriMatch = line.match(/https?:\/\/\S+/);
		if (nameMatch?.[1]) name = nameMatch[1].trim().slice(0, 64);
		if (symMatch?.[1]) symbol = symMatch[1].trim().slice(0, 16);
		if (uriMatch) uri = uriMatch[0];
	}

	return {
		venue: "pumpfun",
		chain: "solana",
		address: mint,
		name,
		symbol,
		uri,
		launched_at: tx.blockTime
			? new Date(tx.blockTime * 1000).toISOString()
			: new Date().toISOString(),
		lifecycle_stage: "launched",
	};
}

export async function fetchPumpfunGraduations(
	knownMints: string[],
): Promise<string[]> {
	const url = await solanaRpcUrl();
	if (!url || knownMints.length === 0) return [];
	const set = new Set(knownMints.map((m) => m.toLowerCase()));
	const sigs = await rpcCall<SignatureInfo[]>(url, "getSignaturesForAddress", [
		PUMPFUN_PROGRAM,
		{ limit: 40 },
	]);
	if (!sigs) return [];
	const graduated: string[] = [];
	for (const s of sigs.slice(0, 20)) {
		const tx = await rpcCall<Tx>(url, "getTransaction", [s.signature, TX_READ]);
		const logs = tx?.meta?.logMessages?.join("\n") ?? "";
		if (!/migrat|graduate|complete/i.test(logs)) continue;
		const keys = tx ? accountKeysOf(tx) : [];
		for (const k of keys) {
			if (set.has(k.toLowerCase())) graduated.push(k);
		}
	}
	return [...new Set(graduated)];
}
