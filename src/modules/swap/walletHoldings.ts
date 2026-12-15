/**
 * Token balances for a wallet, intersected with CoinGecko Desk top-30 mints.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { solanaRpcUrl } from "#/modules/chain/client";
import { getOutbreakDesk } from "#/data/queries/outbreakDesk";
import { readCachedCgMints } from "#/modules/swap/deskVerifiedMints";

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export type DeskHolding = {
	symbol: string;
	name: string;
	mint: string;
	amount: number;
	decimals: number;
	uiAmount: number;
	priceUsd: number | null;
	valueUsd: number | null;
	imageUrl: string | null;
	rank: number | null;
};

export type DeskHoldingsResult = {
	owner: string;
	solLamports: number;
	solUi: number;
	/** Spot SOL/USD for converting cost basis to USD PnL */
	solPriceUsd: number | null;
	holdings: DeskHolding[];
	error: string | null;
};

async function deskMints(): Promise<
	Array<{
		mint: string;
		symbol: string;
		name: string;
		priceUsd: number | null;
		imageUrl: string | null;
		rank: number | null;
	}>
> {
	const desk = await getOutbreakDesk();
	const fromDesk = (desk.memes ?? [])
		.map((m) => ({
			mint: (m.solanaAddress ?? "").trim(),
			symbol: m.symbol,
			name: m.name,
			priceUsd: m.priceUsd,
			imageUrl: m.imageUrl,
			rank: m.rank,
			coingeckoId: m.coingeckoId,
		}))
		.filter((m) => m.mint.length >= 32);

	// Fill any still-missing mints from the CG cache (Desk snapshot may lag).
	const missingIds = (desk.memes ?? [])
		.filter((m) => !(m.solanaAddress ?? "").trim())
		.map((m) => m.coingeckoId);
	if (missingIds.length) {
		const cached = await readCachedCgMints(missingIds);
		for (const meme of desk.memes ?? []) {
			if ((meme.solanaAddress ?? "").trim()) continue;
			const mint = cached.get(meme.coingeckoId);
			if (!mint) continue;
			fromDesk.push({
				mint,
				symbol: meme.symbol,
				name: meme.name,
				priceUsd: meme.priceUsd,
				imageUrl: meme.imageUrl,
				rank: meme.rank,
				coingeckoId: meme.coingeckoId,
			});
		}
	}

	const byMint = new Map<string, (typeof fromDesk)[number]>();
	for (const row of fromDesk) {
		byMint.set(row.mint.toLowerCase(), row);
	}
	return [...byMint.values()];
}

function parseTokenAccount(account: {
	data: { parsed?: unknown };
}): {
	mint: string;
	amount: number;
	decimals: number;
	uiAmount: number;
} | null {
	const parsed = account.data.parsed as {
		info?: {
			mint?: string;
			tokenAmount?: {
				amount?: string;
				decimals?: number;
				uiAmount?: number | null;
			};
		};
	};
	const mint = parsed.info?.mint ?? "";
	if (!mint) return null;
	const amount = Number(parsed.info?.tokenAmount?.amount ?? 0);
	if (!amount) return null;
	const decimals = Number(parsed.info?.tokenAmount?.decimals ?? 0);
	const uiAmount =
		parsed.info?.tokenAmount?.uiAmount ?? amount / 10 ** decimals;
	return { mint, amount, decimals, uiAmount };
}

export async function listDeskTop30Holdings(
	owner: string,
): Promise<DeskHoldingsResult> {
	const rpc = await solanaRpcUrl();
	if (!rpc) {
		return {
			owner,
			solLamports: 0,
			solUi: 0,
			solPriceUsd: null,
			holdings: [],
			error: "Solana RPC not configured (Alchemy)",
		};
	}

	let ownerPk: PublicKey;
	try {
		ownerPk = new PublicKey(owner);
	} catch {
		return {
			owner,
			solLamports: 0,
			solUi: 0,
			solPriceUsd: null,
			holdings: [],
			error: "Invalid wallet address",
		};
	}

	const connection = new Connection(rpc, "confirmed");
	const [balance, classic, token2022, targets] = await Promise.all([
		connection.getBalance(ownerPk),
		connection.getParsedTokenAccountsByOwner(ownerPk, {
			programId: new PublicKey(TOKEN_PROGRAM),
		}),
		connection.getParsedTokenAccountsByOwner(ownerPk, {
			programId: new PublicKey(TOKEN_2022_PROGRAM),
		}),
		deskMints(),
	]);

	const byMint = new Map(
		targets.map((t) => [t.mint.toLowerCase(), t] as const),
	);
	const holdings: DeskHolding[] = [];
	const seen = new Set<string>();

	for (const { account } of [...classic.value, ...token2022.value]) {
		const parsed = parseTokenAccount(account);
		if (!parsed) continue;
		const meta = byMint.get(parsed.mint.toLowerCase());
		if (!meta) continue;
		const key = parsed.mint.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		const priceUsd = meta.priceUsd;
		holdings.push({
			symbol: meta.symbol,
			name: meta.name,
			mint: parsed.mint,
			amount: parsed.amount,
			decimals: parsed.decimals,
			uiAmount: parsed.uiAmount,
			priceUsd,
			valueUsd:
				priceUsd != null && Number.isFinite(parsed.uiAmount)
					? priceUsd * parsed.uiAmount
					: null,
			imageUrl: meta.imageUrl,
			rank: meta.rank,
		});
	}

	holdings.sort(
		(a, b) =>
			(b.valueUsd ?? 0) - (a.valueUsd ?? 0) ||
			b.uiAmount - a.uiAmount,
	);

	return {
		owner,
		solLamports: balance,
		solUi: balance / 1e9,
		solPriceUsd: await fetchSolPriceUsd(),
		holdings,
		error: null,
	};
}

const WSOL = "So11111111111111111111111111111111111111112";

async function fetchSolPriceUsd(): Promise<number | null> {
	// CoinGecko Pro (same key as Desk) — free api.coingecko.com is often blocked on Workers.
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
				if (typeof n === "number" && Number.isFinite(n) && n > 0) return n;
			}
		}
	} catch {
		/* fall through */
	}

	// Jupiter price API fallback
	try {
		const res = await fetch(
			`https://api.jup.ag/price/v2?ids=${WSOL}`,
			{ signal: AbortSignal.timeout(8000) },
		);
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
