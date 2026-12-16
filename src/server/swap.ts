import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const buySchema = z.object({
	outputMint: z.string().min(32).max(64),
	solAmount: z.number().positive().max(100),
	taker: z.string().min(32).max(64),
	slippageBps: z.number().int().min(1).max(5_000).optional(),
	acceptedDisclaimer: z.literal(true),
});

const sellSchema = z.object({
	inputMint: z.string().min(32).max(64),
	amount: z
		.string()
		.regex(/^\d+$/)
		.refine((v) => v !== "0", "Amount required"),
	taker: z.string().min(32).max(64),
	slippageBps: z.number().int().min(1).max(5_000).optional(),
	acceptedDisclaimer: z.literal(true),
});

async function requireDeskVerifiedMint(mint: string): Promise<string | null> {
	const { isDeskVerifiedMint } = await import(
		"#/modules/swap/deskVerifiedMints"
	);
	const ok = await isDeskVerifiedMint(mint);
	return ok ? null : "Mint is not a CoinGecko-verified Desk top-30 token";
}

export const buildDeskBuyFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => buySchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		const blocked = await requireDeskVerifiedMint(data.outputMint);
		if (blocked) return { ok: false as const, error: blocked };
		const { buildSolToMintSwap } = await import("#/modules/swap/jupiter");
		return buildSolToMintSwap({
			outputMint: data.outputMint,
			solAmount: data.solAmount,
			taker: data.taker,
			slippageBps: data.slippageBps,
		});
	});

export const buildDeskSellFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => sellSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		const blocked = await requireDeskVerifiedMint(data.inputMint);
		if (blocked) return { ok: false as const, error: blocked };
		const { buildMintToSolSwap } = await import("#/modules/swap/jupiter");
		return buildMintToSolSwap({
			inputMint: data.inputMint,
			amount: data.amount,
			taker: data.taker,
			slippageBps: data.slippageBps,
		});
	});

const recordSchema = z.object({
	side: z.enum(["buy", "sell"]),
	mint: z.string().min(32).max(64),
	symbol: z.string().min(1).max(32),
	wallet: z.string().min(32).max(64),
	qtyAtomic: z.string().regex(/^\d+$/),
	qtyUi: z.number().nonnegative(),
	solAtomic: z.string().regex(/^\d+$/),
	priceUsd: z.number().nullable().optional(),
	feeBps: z.number().int().min(0).max(10_000),
	signature: z.string().min(32).max(128),
});

export const recordDeskTradeFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => recordSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const session = await requireSignedInSession();
		if (data.qtyAtomic === "0" || data.solAtomic === "0") {
			return {
				ok: false as const,
				error: "Trade amounts missing — ledger not updated",
			};
		}
		let qtyUi = data.qtyUi;
		try {
			const { solanaRpcUrl } = await import("#/modules/chain/client");
			const rpc = await solanaRpcUrl();
			if (rpc) {
				const res = await fetch(rpc, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						jsonrpc: "2.0",
						id: 1,
						method: "getAccountInfo",
						params: [data.mint, { encoding: "jsonParsed" }],
					}),
				});
				const json = (await res.json()) as {
					result?: {
						value?: {
							data?: { parsed?: { info?: { decimals?: number } } };
						};
					};
				};
				const decimals = json.result?.value?.data?.parsed?.info?.decimals;
				if (typeof decimals === "number" && decimals >= 0) {
					qtyUi = Number(data.qtyAtomic) / 10 ** decimals;
				}
			}
		} catch {
			/* keep client qtyUi */
		}
		if (!Number.isFinite(qtyUi) || qtyUi <= 0) {
			return {
				ok: false as const,
				error: "Could not resolve token amount for ledger",
			};
		}
		const solUi = Number(data.solAtomic) / 1e9;
		let priceUsd = data.priceUsd ?? null;
		let finalQty = qtyUi;
		let finalSolAtomic = data.solAtomic;
		try {
			const { resolveFillFromSignature } = await import(
				"#/modules/swap/deskTradeFill"
			);
			const fill = await resolveFillFromSignature({
				signature: data.signature,
				wallet: data.wallet,
				mint: data.mint,
				side: data.side,
				fallbackQtyUi: qtyUi,
				fallbackSolUi: Number.isFinite(solUi) ? solUi : 0,
			});
			if (fill) {
				priceUsd = fill.priceUsd;
				finalQty = fill.qtyUi;
				finalSolAtomic = String(Math.round(fill.solUi * 1e9));
			}
		} catch (error) {
			console.warn(
				"[desk] fill resolve failed",
				error instanceof Error ? error.message : error,
			);
		}
		const { insertDeskTrade } = await import("#/data/queries/deskTrades");
		const row = await insertDeskTrade({
			memberEmail: session.email,
			wallet: data.wallet,
			side: data.side,
			mint: data.mint,
			symbol: data.symbol,
			qtyAtomic: data.qtyAtomic,
			qtyUi: finalQty,
			solAtomic: finalSolAtomic,
			priceUsd,
			feeBps: data.feeBps,
			signature: data.signature,
		});
		return { ok: true as const, trade: row };
	});

export const getWalletConnectConfigFn = createServerFn({
	method: "GET",
}).handler(async () => {
	const { getServerEnv } = await import("#/server/env.server");
	const { resolvePlatformFeeBps } = await import("#/modules/swap/jupiter");
	const projectId =
		(await getServerEnv("VITE_WALLETCONNECT_PROJECT_ID")) ||
		(await getServerEnv("WALLETCONNECT_PROJECT_ID")) ||
		"";
	return {
		projectId,
		feeBps: await resolvePlatformFeeBps(),
	};
});

const broadcastSchema = z.object({
	signedTxBase64: z.string().min(32).max(12_000),
});

/** Submit a wallet-signed swap via Alchemy — browser public RPC returns 403. */
export const broadcastSignedTxFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => broadcastSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		const { solanaRpcUrl } = await import("#/modules/chain/client");
		const rpc = await solanaRpcUrl();
		if (!rpc) {
			return {
				ok: false as const,
				error: "Solana RPC not configured (ALCHEMY_API_KEY)",
			};
		}
		const res = await fetch(rpc, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "sendTransaction",
				params: [
					data.signedTxBase64,
					{
						encoding: "base64",
						skipPreflight: false,
						preflightCommitment: "confirmed",
						maxRetries: 3,
					},
				],
			}),
		});
		const json = (await res.json()) as {
			result?: string;
			error?: { message?: string; code?: number; data?: unknown };
		};
		if (!res.ok || json.error || !json.result) {
			const msg =
				json.error?.message ||
				`RPC ${res.status}` +
					(json.error?.data != null
						? `: ${JSON.stringify(json.error.data)}`
						: "");
			return { ok: false as const, error: msg || "Broadcast failed" };
		}
		return { ok: true as const, signature: json.result };
	});

const holdingsSchema = z.object({
	owner: z.string().min(32).max(64),
});

export const listDeskHoldingsFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => holdingsSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const session = await requireSignedInSession();
		const { listDeskTop30Holdings } = await import(
			"#/modules/swap/walletHoldings"
		);
		const holdings = await listDeskTop30Holdings(data.owner);
		const {
			listDeskTradesForMember,
			listDeskTradesForWallet,
			positionsFromTrades,
		} = await import("#/data/queries/deskTrades");
		// Prefer member ledger (survives wallet reconnect / linked-wallet drift).
		const { updateDeskTradeFill } = await import("#/data/queries/deskTrades");
		const { resolveFillFromSignature } = await import(
			"#/modules/swap/deskTradeFill"
		);
		const byMember = await listDeskTradesForMember(session.email);
		const byWallet = await listDeskTradesForWallet(data.owner);
		const seen = new Set(byMember.map((t) => t.id));
		let trades = [
			...byMember,
			...byWallet.filter((t) => !seen.has(t.id)),
		].sort((a, b) => a.created_at.localeCompare(b.created_at));
		// Backfill missing fill USD from on-chain tx (once).
		for (const t of trades) {
			if (t.price_usd != null && t.price_usd > 0) continue;
			try {
				const fill = await resolveFillFromSignature({
					signature: t.signature,
					wallet: t.wallet,
					mint: t.mint,
					side: t.side,
					fallbackQtyUi: t.qty_ui,
					fallbackSolUi: Number(t.sol_atomic) / 1e9,
				});
				if (!fill) continue;
				await updateDeskTradeFill(t.id, {
					priceUsd: fill.priceUsd,
					qtyUi: fill.qtyUi,
					solAtomic: String(Math.round(fill.solUi * 1e9)),
				});
				t.price_usd = fill.priceUsd;
				t.qty_ui = fill.qtyUi;
				t.sol_atomic = String(Math.round(fill.solUi * 1e9));
			} catch {
				/* keep row */
			}
		}
		const positions = positionsFromTrades(trades);
		const { getLinkedSolanaWallet } = await import(
			"#/data/queries/appSettings"
		);
		const linkedWallet = await getLinkedSolanaWallet(session.email);
		return { ...holdings, trades, positions, linkedWallet };
	});

export const getLinkedWalletFn = createServerFn({ method: "GET" }).handler(
	async () => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const session = await requireSignedInSession();
		const { getLinkedSolanaWallet } = await import(
			"#/data/queries/appSettings"
		);
		return { wallet: await getLinkedSolanaWallet(session.email) };
	},
);

const linkWalletSchema = z.object({
	wallet: z.string().min(32).max(64),
});

export const linkWalletFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => linkWalletSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const session = await requireSignedInSession();
		const { setLinkedSolanaWallet } = await import(
			"#/data/queries/appSettings"
		);
		await setLinkedSolanaWallet(session.email, data.wallet);
		return { ok: true as const, wallet: data.wallet.trim() };
	});

export const unlinkWalletFn = createServerFn({ method: "POST" }).handler(
	async () => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		const session = await requireSignedInSession();
		const { clearLinkedSolanaWallet } = await import(
			"#/data/queries/appSettings"
		);
		await clearLinkedSolanaWallet(session.email);
		return { ok: true as const };
	},
);

const accountChartSchema = z.object({
	mint: z.string().min(32).max(64),
	symbol: z.string().min(1).max(32).optional(),
});

export const getDeskPositionChartFn = createServerFn({ method: "POST" })
	.validator((data: unknown) => accountChartSchema.parse(data))
	.handler(async ({ data }) => {
		const { requireSignedInSession } = await import("#/server/auth.server");
		await requireSignedInSession();
		const { fetchCoinGeckoOhlcv } = await import(
			"#/modules/chain/coingeckoEnrich"
		);
		// 15-minute bars map buys/hover more tightly than hourly Desk sparklines.
		let candles = await fetchCoinGeckoOhlcv(data.mint, {
			timeframe: "minute",
			aggregateMinutes: 15,
			limit: 192,
			poolFallback: true,
		});
		if (candles.length < 4) {
			candles = await fetchCoinGeckoOhlcv(data.mint, {
				timeframe: "hour",
				limit: 48,
				poolFallback: true,
			});
		}
		let traction: Array<{ t: number; mentions: number }> = [];
		let meta: {
			r0Now: number | null;
			band: string | null;
			firstSeenAt: string | null;
			postCount: number;
		} = { r0Now: null, band: null, firstSeenAt: null, postCount: 0 };
		try {
			const { getOutbreakDesk } = await import("#/data/queries/outbreakDesk");
			const desk = await getOutbreakDesk();
			const meme = desk.memes.find(
				(m) =>
					(m.solanaAddress ?? "").toLowerCase() === data.mint.toLowerCase() ||
					(data.symbol &&
						m.symbol.toLowerCase() === data.symbol.toLowerCase()),
			);
			traction = (meme?.traction?.mentionSeries ?? []).map((p) => ({
				t: p.t,
				mentions: p.mentions,
			}));
			if (meme?.traction) {
				meta = {
					r0Now: meme.traction.r0Now ?? null,
					band: meme.traction.band ?? null,
					firstSeenAt: meme.traction.firstSeenAt ?? null,
					postCount: meme.traction.postCount ?? 0,
				};
			}
		} catch {
			/* desk optional */
		}
		return { candles, traction, meta };
	});
