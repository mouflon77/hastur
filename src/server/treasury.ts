import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export type TreasuryTxAmount = {
	asset: "SOL" | "WSOL" | "USDC" | "OTHER";
	uiAmount: number;
	/** Net change for treasury accounts: positive = in, negative = out */
	direction: "in" | "out" | "unknown";
};

export type TreasuryTrader = {
	email: string;
	handle: string | null;
	wallet: string;
	side: "buy" | "sell";
	symbol: string;
	qtyUi: number;
};

export type TreasurySignature = {
	signature: string;
	slot: number | null;
	blockTime: number | null;
	err: boolean;
	source: string;
	/** Accounts involved that we care about */
	accounts: string[];
	amounts: TreasuryTxAmount[];
	summary: string | null;
	/** Desk ledger match — who generated this fee / trade */
	trader: TreasuryTrader | null;
};

export type TreasuryOverview = {
	feeBps: number;
	owner: string | null;
	wsolAta: string | null;
	usdcAta: string | null;
	solLamports: number | null;
	wsolUi: number | null;
	usdcUi: number | null;
	signatures: TreasurySignature[];
	error: string | null;
};

type RpcTx = {
	blockTime?: number | null;
	meta?: {
		err: unknown;
		preBalances?: number[];
		postBalances?: number[];
		preTokenBalances?: Array<{
			accountIndex: number;
			mint: string;
			owner?: string;
			uiTokenAmount?: { uiAmount?: number | null; decimals?: number; amount?: string };
		}>;
		postTokenBalances?: Array<{
			accountIndex: number;
			mint: string;
			owner?: string;
			uiTokenAmount?: { uiAmount?: number | null; decimals?: number; amount?: string };
		}>;
	} | null;
	transaction?: {
		message?: {
			accountKeys?: Array<string | { pubkey: string }>;
		};
	};
};

function accountKeyStr(k: string | { pubkey: string }): string {
	return typeof k === "string" ? k : k.pubkey;
}

function tokenUi(
	bal:
		| {
				uiTokenAmount?: {
					uiAmount?: number | null;
					decimals?: number;
					amount?: string;
				};
		  }
		| undefined,
): number {
	const u = bal?.uiTokenAmount;
	if (!u) return 0;
	if (u.uiAmount != null) return u.uiAmount;
	if (u.amount != null && u.decimals != null) {
		return Number(u.amount) / 10 ** u.decimals;
	}
	return 0;
}

function summarizeAmounts(amounts: TreasuryTxAmount[]): string | null {
	if (!amounts.length) return null;
	return amounts
		.map((a) => {
			const sign = a.direction === "in" ? "+" : a.direction === "out" ? "−" : "";
			const n =
				a.asset === "USDC"
					? a.uiAmount.toFixed(2)
					: a.uiAmount >= 1
						? a.uiAmount.toFixed(4)
						: a.uiAmount.toPrecision(4);
			return `${sign}${n} ${a.asset}`;
		})
		.join(" · ");
}

function parseTreasuryDeltas(
	tx: RpcTx,
	watch: { owner: string | null; wsolAta: string | null; usdcAta: string | null },
): { amounts: TreasuryTxAmount[]; accounts: string[] } {
	const keys = (tx.transaction?.message?.accountKeys ?? []).map(accountKeyStr);
	const meta = tx.meta;
	const amounts: TreasuryTxAmount[] = [];
	const accounts: string[] = [];

	const watched = new Set(
		[watch.owner, watch.wsolAta, watch.usdcAta].filter(Boolean) as string[],
	);

	if (meta?.preBalances && meta.postBalances && watch.owner) {
		const idx = keys.findIndex((k) => k === watch.owner);
		if (idx >= 0) {
			const delta =
				(meta.postBalances[idx] ?? 0) - (meta.preBalances[idx] ?? 0);
			if (Math.abs(delta) > 5000) {
				// ignore tiny rent/fee noise under ~0.000005 SOL unless larger
				accounts.push(watch.owner);
				const ui = Math.abs(delta) / 1e9;
				amounts.push({
					asset: "SOL",
					uiAmount: ui,
					direction: delta > 0 ? "in" : "out",
				});
			} else if (idx >= 0) {
				accounts.push(watch.owner);
			}
		}
	}

	type TokKey = string;
	const preMap = new Map<TokKey, number>();
	const postMap = new Map<TokKey, number>();

	function tokKey(mint: string, owner: string | undefined, accountIndex: number) {
		const acct = keys[accountIndex] ?? "";
		return `${mint}|${owner ?? ""}|${acct}`;
	}

	for (const b of meta?.preTokenBalances ?? []) {
		preMap.set(tokKey(b.mint, b.owner, b.accountIndex), tokenUi(b));
	}
	for (const b of meta?.postTokenBalances ?? []) {
		postMap.set(tokKey(b.mint, b.owner, b.accountIndex), tokenUi(b));
	}

	const allKeys = new Set([...preMap.keys(), ...postMap.keys()]);
	for (const k of allKeys) {
		const [mint, owner, acct] = k.split("|");
		const relevant =
			(acct && watched.has(acct)) ||
			(watch.owner && owner === watch.owner) ||
			(watch.wsolAta && acct === watch.wsolAta) ||
			(watch.usdcAta && acct === watch.usdcAta);
		if (!relevant) continue;
		if (acct) accounts.push(acct);

		const delta = (postMap.get(k) ?? 0) - (preMap.get(k) ?? 0);
		if (Math.abs(delta) < 1e-9) continue;

		let asset: TreasuryTxAmount["asset"] = "OTHER";
		if (mint === WSOL_MINT) asset = "WSOL";
		else if (mint === USDC_MINT) asset = "USDC";

		amounts.push({
			asset,
			uiAmount: Math.abs(delta),
			direction: delta > 0 ? "in" : "out",
		});
	}

	// Deduplicate accounts
	const uniqAccts = [...new Set(accounts)];

	// Merge same asset+direction
	const merged = new Map<string, TreasuryTxAmount>();
	for (const a of amounts) {
		const key = `${a.asset}:${a.direction}`;
		const prev = merged.get(key);
		if (prev) prev.uiAmount += a.uiAmount;
		else merged.set(key, { ...a });
	}

	return { amounts: [...merged.values()], accounts: uniqAccts };
}

async function loadTreasuryOverview(): Promise<TreasuryOverview> {
	const { getServerEnv } = await import("#/server/env.server");
	const { resolvePlatformFeeBps } = await import("#/modules/swap/jupiter");
	const { solanaRpcUrl } = await import("#/modules/chain/client");

	const feeBps = await resolvePlatformFeeBps();
	const wsolAta =
		(await getServerEnv("SWAP_FEE_ACCOUNT_WSOL"))?.trim() || null;
	const usdcAta =
		(await getServerEnv("SWAP_FEE_ACCOUNT_USDC"))?.trim() || null;
	let owner =
		(await getServerEnv("SWAP_TREASURY_OWNER"))?.trim() || null;

	const rpc = await solanaRpcUrl();
	if (!rpc) {
		return {
			feeBps,
			owner,
			wsolAta,
			usdcAta,
			solLamports: null,
			wsolUi: null,
			usdcUi: null,
			signatures: [],
			error: "Solana RPC not configured",
		};
	}

	async function rpcCall<T>(
		method: string,
		params: unknown[],
	): Promise<T | null> {
		try {
			const res = await fetch(rpc!, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
			});
			const json = (await res.json()) as { result?: T; error?: { message?: string } };
			return json.result ?? null;
		} catch {
			return null;
		}
	}

	if (!owner && wsolAta) {
		const info = await rpcCall<{
			value?: {
				data?: {
					parsed?: { info?: { owner?: string } };
				};
			};
		}>("getAccountInfo", [wsolAta, { encoding: "jsonParsed" }]);
		owner = info?.value?.data?.parsed?.info?.owner ?? null;
	}

	let solLamports: number | null = null;
	if (owner) {
		// RPC shape is { context, value: lamports } — not a bare number.
		const bal = await rpcCall<{ value?: number } | number>("getBalance", [
			owner,
		]);
		if (typeof bal === "number") solLamports = bal;
		else if (bal && typeof bal.value === "number") solLamports = bal.value;
	}

	async function tokenBalanceUi(ata: string | null): Promise<number | null> {
		if (!ata) return null;
		const bal = await rpcCall<{
			value?: {
				uiAmount?: number | null;
				amount?: string;
				decimals?: number;
			};
		}>("getTokenAccountBalance", [ata]);
		if (bal?.value?.uiAmount != null) return bal.value.uiAmount;
		if (bal?.value?.amount && bal.value.decimals != null) {
			return Number(bal.value.amount) / 10 ** bal.value.decimals;
		}
		return null;
	}

	const [wsolUi, usdcUi] = await Promise.all([
		tokenBalanceUi(wsolAta),
		tokenBalanceUi(usdcAta),
	]);

	type SigRow = {
		signature: string;
		slot: number;
		blockTime: number | null;
		err: unknown;
	};

	type SoftSig = {
		signature: string;
		slot: number | null;
		blockTime: number | null;
		err: boolean;
		source: string;
	};
	const soft: SoftSig[] = [];

	async function pullSigs(addr: string | null, source: string) {
		if (!addr) return;
		const rows = await rpcCall<SigRow[]>("getSignaturesForAddress", [
			addr,
			{ limit: 30 },
		]);
		for (const row of rows ?? []) {
			soft.push({
				signature: row.signature,
				slot: row.slot ?? null,
				blockTime: row.blockTime ?? null,
				err: Boolean(row.err),
				source,
			});
		}
	}

	await pullSigs(owner, "owner");
	await pullSigs(wsolAta, "wsol");
	await pullSigs(usdcAta, "usdc");
	soft.sort(
		(a, b) =>
			(b.blockTime ?? 0) - (a.blockTime ?? 0) ||
			(b.slot ?? 0) - (a.slot ?? 0),
	);
	const seen = new Set<string>();
	const unique = soft.filter((s) => {
		if (seen.has(s.signature)) return false;
		seen.add(s.signature);
		return true;
	}).slice(0, 24);

	// Enrich with amounts (batched, capped for Worker CPU)
	const watch = { owner, wsolAta, usdcAta };
	const signatures: TreasurySignature[] = [];
	const batchSize = 6;
	for (let i = 0; i < unique.length; i += batchSize) {
		const chunk = unique.slice(i, i + batchSize);
		const enriched = await Promise.all(
			chunk.map(async (row) => {
				const tx = await rpcCall<RpcTx>("getTransaction", [
					row.signature,
					{
						encoding: "jsonParsed",
						maxSupportedTransactionVersion: 0,
						commitment: "confirmed",
					},
				]);
				if (!tx) {
					return {
						...row,
						accounts: [],
						amounts: [] as TreasuryTxAmount[],
						summary: null,
						trader: null as TreasuryTrader | null,
					};
				}
				const { amounts, accounts } = parseTreasuryDeltas(tx, watch);
				return {
					...row,
					blockTime: tx.blockTime ?? row.blockTime,
					err: row.err || Boolean(tx.meta?.err),
					accounts,
					amounts,
					summary: summarizeAmounts(amounts),
					trader: null as TreasuryTrader | null,
				};
			}),
		);
		signatures.push(...enriched);
	}

	// Attribute Desk traders from ledger (same signature as Jupiter fee swap)
	try {
		const { mapDeskTradesBySignatures } = await import(
			"#/data/queries/deskTrades"
		);
		const { findMemberByEmail } = await import("#/data/queries/members");
		const { findAdminByEmail } = await import("#/data/queries/admins");
		const bySig = await mapDeskTradesBySignatures(
			signatures.map((s) => s.signature),
		);
		const handleCache = new Map<string, string | null>();
		async function resolveHandle(email: string): Promise<string | null> {
			const key = email.toLowerCase();
			if (handleCache.has(key)) return handleCache.get(key) ?? null;
			const member = await findMemberByEmail(key);
			if (member?.name) {
				handleCache.set(key, member.name);
				return member.name;
			}
			const admin = await findAdminByEmail(key);
			const handle = admin?.name ?? null;
			handleCache.set(key, handle);
			return handle;
		}
		for (const row of signatures) {
			const trade = bySig.get(row.signature);
			if (!trade) continue;
			row.trader = {
				email: trade.member_email,
				handle: await resolveHandle(trade.member_email),
				wallet: trade.wallet,
				side: trade.side,
				symbol: trade.symbol,
				qtyUi: trade.qty_ui,
			};
		}
	} catch {
		/* ledger optional */
	}

	return {
		feeBps,
		owner,
		wsolAta,
		usdcAta,
		solLamports,
		wsolUi,
		usdcUi,
		signatures,
		error: null,
	};
}

export const getTreasuryOverviewFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { requireAdminSession } = await import("#/server/auth.server");
		await requireAdminSession();
		return loadTreasuryOverview();
	},
);

const feeSchema = z.object({
	feeBps: z.number().int().min(0).max(10_000),
});

export const setPlatformFeeBpsFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => feeSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireAdminSession } = await import("#/server/auth.server");
		const session = await requireAdminSession();
		const { setAppSetting, SWAP_FEE_BPS_KEY } = await import(
			"#/data/queries/appSettings"
		);
		await setAppSetting(
			SWAP_FEE_BPS_KEY,
			String(data.feeBps),
			session.email,
		);
		return { ok: true as const, feeBps: data.feeBps };
	});

const withdrawCheckSchema = z.object({
	fromWallet: z.string().min(32).max(64),
});

/** Super-admin only: confirm connected wallet is the treasury owner. */
export const assertTreasuryWithdrawWalletFn = createServerFn({
	method: "POST",
})
	.validator((data: unknown) => withdrawCheckSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSuperSession } = await import("#/server/auth.server");
		await requireSuperSession();
		const overview = await loadTreasuryOverview();
		const owner = overview.owner?.trim() ?? "";
		if (!owner) {
			return {
				ok: false as const,
				error: "Treasury owner unknown — set SWAP_TREASURY_OWNER",
			};
		}
		if (owner !== data.fromWallet.trim()) {
			return {
				ok: false as const,
				error: `Connect treasury wallet ${owner.slice(0, 4)}…${owner.slice(-4)}`,
				owner,
			};
		}
		return {
			ok: true as const,
			owner,
			wsolAta: overview.wsolAta,
			usdcAta: overview.usdcAta,
		};
	});
