/**
 * Resolve Desk swap fill price from the confirmed Solana transaction.
 * Buy: SOL spent ÷ tokens received → × SOL/USD = token USD fill.
 */

import { solanaRpcUrl } from "#/modules/chain/client";

const WSOL = "So11111111111111111111111111111111111111112";

type TokenBal = {
	accountIndex: number;
	mint: string;
	owner?: string;
	uiTokenAmount?: {
		uiAmount?: number | null;
		decimals?: number;
		amount?: string;
	};
};

type TxResult = {
	meta?: {
		err?: unknown;
		preBalances?: number[];
		postBalances?: number[];
		preTokenBalances?: TokenBal[] | null;
		postTokenBalances?: TokenBal[] | null;
		fee?: number;
	} | null;
	transaction?: {
		message?: {
			accountKeys?: Array<string | { pubkey?: string }>;
		};
	} | null;
};

function keyStr(k: string | { pubkey?: string } | undefined): string {
	if (!k) return "";
	if (typeof k === "string") return k;
	return k.pubkey ?? "";
}

function tokenUi(b: TokenBal | undefined): number {
	if (!b?.uiTokenAmount) return 0;
	const u = b.uiTokenAmount.uiAmount;
	if (u != null && Number.isFinite(u)) return u;
	const raw = b.uiTokenAmount.amount;
	const dec = b.uiTokenAmount.decimals ?? 0;
	if (raw != null && /^\d+$/.test(raw)) return Number(raw) / 10 ** dec;
	return 0;
}

function ownerTokenDelta(
	pre: TokenBal[] | null | undefined,
	post: TokenBal[] | null | undefined,
	owner: string,
	mint: string,
): number {
	const mintLc = mint.toLowerCase();
	const ownerLc = owner.toLowerCase();
	const preRow = (pre ?? []).find(
		(b) =>
			b.mint?.toLowerCase() === mintLc &&
			(b.owner?.toLowerCase() === ownerLc || !b.owner),
	);
	const postRow = (post ?? []).find(
		(b) =>
			b.mint?.toLowerCase() === mintLc &&
			(b.owner?.toLowerCase() === ownerLc || !b.owner),
	);
	// Prefer rows that match owner when present
	const preOwned = (pre ?? []).filter(
		(b) =>
			b.mint?.toLowerCase() === mintLc &&
			b.owner?.toLowerCase() === ownerLc,
	);
	const postOwned = (post ?? []).filter(
		(b) =>
			b.mint?.toLowerCase() === mintLc &&
			b.owner?.toLowerCase() === ownerLc,
	);
	const preAmt = preOwned.length
		? preOwned.reduce((s, b) => s + tokenUi(b), 0)
		: tokenUi(preRow);
	const postAmt = postOwned.length
		? postOwned.reduce((s, b) => s + tokenUi(b), 0)
		: tokenUi(postRow);
	return postAmt - preAmt;
}

async function fetchSolUsd(): Promise<number | null> {
	try {
		const { getCoinGeckoKey } = await import("#/modules/chain/client");
		const key = await getCoinGeckoKey();
		if (key) {
			const res = await fetch(
				"https://pro-api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
				{
					headers: {
						Accept: "application/json",
						"x-cg-pro-api-key": key,
					},
					signal: AbortSignal.timeout(8000),
				},
			);
			if (res.ok) {
				const json = (await res.json()) as { solana?: { usd?: number } };
				const n = json.solana?.usd;
				if (typeof n === "number" && n > 0) return n;
			}
		}
	} catch {
		/* fall through */
	}
	try {
		const res = await fetch(`https://api.jup.ag/price/v2?ids=${WSOL}`, {
			signal: AbortSignal.timeout(8000),
		});
		if (res.ok) {
			const json = (await res.json()) as {
				data?: Record<string, { price?: string | number } | null>;
			};
			const raw = json.data?.[WSOL]?.price;
			const n = typeof raw === "number" ? raw : Number(raw);
			if (Number.isFinite(n) && n > 0) return n;
		}
	} catch {
		/* optional */
	}
	return null;
}

export type DeskFill = {
	qtyUi: number;
	solUi: number;
	/** Token USD price at fill (SOL spent per token × SOL/USD). */
	priceUsd: number;
	solPriceUsd: number;
};

/**
 * Read confirmed swap + mark token USD using live SOL/USD
 * (same moment as confirm — good enough for Desk PnL / chart marker).
 */
export async function resolveFillFromSignature(opts: {
	signature: string;
	wallet: string;
	mint: string;
	side: "buy" | "sell";
	/** Fallback atomics from Jupiter quote if tx meta is thin */
	fallbackQtyUi?: number;
	fallbackSolUi?: number;
}): Promise<DeskFill | null> {
	const rpc = await solanaRpcUrl();
	if (!rpc) return null;

	let qtyUi = opts.fallbackQtyUi ?? 0;
	let solUi = opts.fallbackSolUi ?? 0;

	try {
		const res = await fetch(rpc, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "getTransaction",
				params: [
					opts.signature,
					{
						encoding: "jsonParsed",
						commitment: "confirmed",
						maxSupportedTransactionVersion: 0,
					},
				],
			}),
		});
		const json = (await res.json()) as { result?: TxResult | null };
		const tx = json.result;
		if (tx?.meta && !tx.meta.err) {
			const keys = (tx.transaction?.message?.accountKeys ?? []).map(keyStr);
			const walletLc = opts.wallet.toLowerCase();
			const idx = keys.findIndex((k) => k.toLowerCase() === walletLc);

			const tokenDelta = ownerTokenDelta(
				tx.meta.preTokenBalances,
				tx.meta.postTokenBalances,
				opts.wallet,
				opts.mint,
			);
			const wsolDelta = ownerTokenDelta(
				tx.meta.preTokenBalances,
				tx.meta.postTokenBalances,
				opts.wallet,
				WSOL,
			);

			let nativeSolDelta = 0;
			if (idx >= 0 && tx.meta.preBalances && tx.meta.postBalances) {
				nativeSolDelta =
					(tx.meta.postBalances[idx]! - tx.meta.preBalances[idx]!) / 1e9;
			}

			if (opts.side === "buy") {
				if (tokenDelta > 0) qtyUi = tokenDelta;
				// SOL out = native drop + WSOL drop (wrap), ignore tiny fee noise via abs
				const spent = Math.max(0, -nativeSolDelta) + Math.max(0, -wsolDelta);
				if (spent > 0) solUi = spent;
			} else {
				if (tokenDelta < 0) qtyUi = Math.abs(tokenDelta);
				const received = Math.max(0, nativeSolDelta) + Math.max(0, wsolDelta);
				if (received > 0) solUi = received;
			}
		}
	} catch (error) {
		console.warn(
			"[desk-fill] getTransaction failed",
			error instanceof Error ? error.message : error,
		);
	}

	if (!(qtyUi > 0) || !(solUi > 0)) return null;
	const solPriceUsd = await fetchSolUsd();
	if (solPriceUsd == null || !(solPriceUsd > 0)) return null;
	const priceUsd = (solUi / qtyUi) * solPriceUsd;
	if (!(priceUsd > 0) || !Number.isFinite(priceUsd)) return null;
	return { qtyUi, solUi, priceUsd, solPriceUsd };
}
