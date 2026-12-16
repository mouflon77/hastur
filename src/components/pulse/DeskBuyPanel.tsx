import { useEffect, useState, useTransition } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useServerFn } from "@tanstack/react-start";
import {
	broadcastSignedTxFn,
	buildDeskBuyFn,
	buildDeskSellFn,
	getWalletConnectConfigFn,
	recordDeskTradeFn,
} from "#/server/swap";
import type {
	JupiterBuildError,
	JupiterBuildResult,
} from "#/modules/swap/jupiter";
import { signAndSendBuiltSwap } from "#/modules/swap/sendBuiltSwap";
import {
	BUY_DISCLAIMER_SHORT,
	BUY_ELIGIBILITY_SUMMARY,
	DESK_TRADE_TERMS_VERSION,
} from "#/lib/buyDisclaimer";
import {
	readDeskTradeTermsAccepted,
	subscribeDeskTradeTerms,
	writeDeskTradeTermsAccepted,
} from "#/lib/deskTradeTerms";
import { CreateWalletLink, WalletConnectButton } from "#/components/wallet/WalletConnectButton";
import { cn } from "#/lib/cn";

function TradeTermsGate({
	accepted,
	onAccept,
	onRevoke,
}: {
	accepted: boolean;
	onAccept: () => void;
	onRevoke: () => void;
}) {
	const [expanded, setExpanded] = useState(!accepted);

	useEffect(() => {
		if (!accepted) setExpanded(true);
		else setExpanded(false);
	}, [accepted]);

	if (accepted && !expanded) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 px-2.5 py-1.5">
				<p className="text-[10px] text-emerald-300/90">
					Trade terms accepted
					<span className="ml-1 text-muted-foreground">
						· v{DESK_TRADE_TERMS_VERSION}
					</span>
				</p>
				<div className="flex items-center gap-2">
					<button
						type="button"
						className="text-[10px] font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
						onClick={() => setExpanded(true)}
					>
						View / revise
					</button>
				</div>
			</div>
		);
	}

	return (
		<div className="space-y-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-2">
			<p className="text-[10px] font-semibold tracking-wide text-amber-200/90 uppercase">
				Accept trade terms to buy or sell
			</p>
			<p className="text-[10px] leading-snug text-amber-200/80">
				{BUY_ELIGIBILITY_SUMMARY}
			</p>
			<p className="text-[10px] leading-snug text-muted-foreground">
				{BUY_DISCLAIMER_SHORT}
			</p>
			<div className="flex flex-wrap items-center gap-2">
				{accepted ? (
					<>
						<button
							type="button"
							className="btn-glass text-[10px]"
							onClick={() => setExpanded(false)}
						>
							Minimize
						</button>
						<button
							type="button"
							className="text-[10px] font-semibold text-rose-300/90 underline-offset-2 hover:underline"
							onClick={() => {
								onRevoke();
								setExpanded(true);
							}}
						>
							Revoke acceptance
						</button>
					</>
				) : (
					<button
						type="button"
						className="btn-brand text-[10px]"
						onClick={() => {
							onAccept();
							setExpanded(false);
						}}
					>
						I accept — enable trading
					</button>
				)}
			</div>
		</div>
	);
}

export function DeskBuyPanel({
	symbol,
	mint,
	compact,
	/** When set, panel opens in sell mode with this atomic balance */
	sellBalance,
}: {
	symbol: string;
	mint: string | null | undefined;
	compact?: boolean;
	sellBalance?: { amount: string; decimals: number; uiAmount: number };
}) {
	const { publicKey, connected, sendTransaction, signTransaction } =
		useWallet();
	const { connection } = useConnection();
	const { setVisible } = useWalletModal();
	const buildBuy = useServerFn(buildDeskBuyFn);
	const buildSell = useServerFn(buildDeskSellFn);
	const recordTrade = useServerFn(recordDeskTradeFn);
	const broadcastTx = useServerFn(broadcastSignedTxFn);
	const loadFee = useServerFn(getWalletConnectConfigFn);
	const [open, setOpen] = useState(false);
	const [side, setSide] = useState<"buy" | "sell">(
		sellBalance ? "sell" : "buy",
	);
	const [solAmount, setSolAmount] = useState("0.05");
	const [sellPct, setSellPct] = useState(100);
	const [accepted, setAccepted] = useState(false);
	const [hint, setHint] = useState<string | null>(null);
	const [feeBps, setFeeBps] = useState(40);
	const [pending, start] = useTransition();

	useEffect(() => {
		setAccepted(readDeskTradeTermsAccepted());
		return subscribeDeskTradeTerms(setAccepted);
	}, []);

	useEffect(() => {
		loadFee()
			.then((c) => {
				if (c?.feeBps != null) setFeeBps(c.feeBps);
			})
			.catch(() => undefined);
	}, [loadFee]);

	const feeLabel = `${(feeBps / 100).toFixed(feeBps % 100 === 0 ? 1 : 2)}%`;
	const hasMint = Boolean(mint && mint.length >= 32);
	const canSell = Boolean(sellBalance && Number(sellBalance.amount) > 0);

	if (!hasMint) {
		return (
			<span className="text-[10px] text-muted-foreground">
				Trade unavailable · no CoinGecko mint
			</span>
		);
	}

	function sellAtomicAmount(): string | null {
		if (!sellBalance) return null;
		const raw = BigInt(sellBalance.amount);
		if (raw <= 0n) return null;
		const pct = Math.min(100, Math.max(1, Math.floor(sellPct)));
		const qty = (raw * BigInt(pct)) / 100n;
		return qty > 0n ? qty.toString() : null;
	}

	async function onTrade() {
		setHint(null);
		if (!accepted) {
			setHint("Accept trade terms before buying or selling.");
			return;
		}
		if (!connected || !publicKey) {
			setVisible(true);
			return;
		}
		start(async () => {
			try {
				let result: JupiterBuildResult | JupiterBuildError;
				if (side === "buy") {
					const amount = Number(solAmount);
					if (!Number.isFinite(amount) || amount <= 0) {
						setHint("Enter a valid SOL amount.");
						return;
					}
					result = (await buildBuy({
						data: {
							outputMint: mint!,
							solAmount: amount,
							taker: publicKey.toBase58(),
							acceptedDisclaimer: true as const,
							slippageBps: 100,
						},
					})) as JupiterBuildResult | JupiterBuildError;
				} else {
					const amount = sellAtomicAmount();
					if (!amount) {
						setHint("No balance to sell.");
						return;
					}
					result = (await buildSell({
						data: {
							inputMint: mint!,
							amount,
							taker: publicKey.toBase58(),
							acceptedDisclaimer: true as const,
							slippageBps: 100,
						},
					})) as JupiterBuildResult | JupiterBuildError;
				}
				if (!result.ok) {
					setHint(result.error);
					return;
				}
				if (!result.swapTransaction) {
					setHint(
						"Quote ok but no transaction returned — try again or check Jupiter.",
					);
					return;
				}
				const sig = await signAndSendBuiltSwap({
					swapTransaction: result.swapTransaction,
					connection,
					signTransaction: signTransaction ?? undefined,
					sendTransaction,
					broadcastSignedTxBase64: async (signedTxBase64) => {
						const out = await broadcastTx({
							data: { signedTxBase64 },
						});
						if (!out.ok) {
							throw new Error(out.error || "Broadcast failed");
						}
						return out.signature;
					},
				});
				const tokenQtyAtomic =
					side === "buy"
						? result.outAmount
						: sellAtomicAmount() || "";
				const solAtomic =
					side === "buy" ? result.inAmount : result.outAmount || "";
				const atomicOk = (v: string) => /^\d+$/.test(v) && v !== "0";
				if (!atomicOk(tokenQtyAtomic) || !atomicOk(solAtomic)) {
					setHint(
						`Submitted ${sig.slice(0, 8)}… — ledger skipped (missing fill size)`,
					);
					return;
				}
				const tokenDecimals = sellBalance?.decimals ?? 6;
				const qtyUi = Number(tokenQtyAtomic) / 10 ** tokenDecimals;
				try {
					const recorded = await recordTrade({
						data: {
							side,
							mint: mint!,
							symbol,
							wallet: publicKey.toBase58(),
							qtyAtomic: tokenQtyAtomic,
							qtyUi: Number.isFinite(qtyUi) ? qtyUi : 0,
							solAtomic,
							priceUsd: null, // server can enrich; chart uses SOL÷qty×SOL-USD
							feeBps: result.platformFeeBps,
							signature: sig,
						},
					});
					if (recorded && "ok" in recorded && recorded.ok === false) {
						setHint(
							`Submitted ${sig.slice(0, 8)}… — ledger: ${recorded.error}`,
						);
						return;
					}
					setHint(`Submitted ${sig.slice(0, 8)}… · ledger saved`);
				} catch (ledgerErr) {
					console.error("[desk] ledger record failed", ledgerErr);
					setHint(
						`Submitted ${sig.slice(0, 8)}… — ledger not saved (${
							ledgerErr instanceof Error
								? ledgerErr.message
								: "error"
						})`,
					);
				}
			} catch (error) {
				setHint(
					error instanceof Error ? error.message : "Trade failed",
				);
			}
		});
	}

	return (
		<div className={cn(compact ? "" : "mt-2")}>
			<button
				type="button"
				className="inline-flex rounded-full border border-brand/35 bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand transition-colors hover:brightness-110"
				onClick={() => setOpen((v) => !v)}
			>
				{canSell ? `Trade $${symbol}` : `Buy $${symbol}`}
			</button>
			{open ? (
				<div className="mt-2 space-y-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2.5">
					<TradeTermsGate
						accepted={accepted}
						onAccept={() => {
							writeDeskTradeTermsAccepted(true);
							setAccepted(true);
						}}
						onRevoke={() => {
							writeDeskTradeTermsAccepted(false);
							setAccepted(false);
						}}
					/>
					{!accepted ? (
						<p className="text-[10px] text-muted-foreground">
							Buy and sell stay locked until you accept.
						</p>
					) : null}
					{canSell ? (
						<div className="flex gap-1">
							{(["buy", "sell"] as const).map((s) => (
								<button
									key={s}
									type="button"
									disabled={!accepted}
									className={cn(
										"flex-1 rounded-lg px-2 py-1 text-[10px] font-semibold uppercase tracking-wide disabled:opacity-40",
										side === s
											? "bg-brand/20 text-brand"
											: "bg-black/30 text-muted-foreground",
									)}
									onClick={() => setSide(s)}
								>
									{s}
								</button>
							))}
						</div>
					) : null}
					{!connected ? (
						<div className="flex flex-wrap items-center gap-2">
							<WalletConnectButton compact />
							<CreateWalletLink />
						</div>
					) : null}
					{side === "buy" ? (
						<label className="flex items-center gap-2 text-[11px] text-muted-foreground">
							<span className="w-10 shrink-0">SOL</span>
							<input
								type="number"
								min="0.001"
								step="0.01"
								value={solAmount}
								disabled={!accepted}
								onChange={(e) => setSolAmount(e.target.value)}
								className="w-full rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-xs text-foreground outline-none focus:border-brand disabled:opacity-40"
							/>
						</label>
					) : (
						<label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
							<span className="flex items-center justify-between">
								<span>
									Sell {sellPct}% of $
									{symbol}
								</span>
								<span className="num">
									{sellBalance
										? sellBalance.uiAmount < 1
											? sellBalance.uiAmount.toPrecision(4)
											: sellBalance.uiAmount.toLocaleString(
													undefined,
													{ maximumFractionDigits: 4 },
												)
										: "0"}
								</span>
							</span>
							<input
								type="range"
								min={1}
								max={100}
								step={1}
								value={sellPct}
								disabled={!accepted}
								onChange={(e) => setSellPct(Number(e.target.value))}
								className="w-full accent-brand disabled:opacity-40"
							/>
						</label>
					)}
					<button
						type="button"
						className="btn-amber w-full text-[11px] tracking-wide disabled:opacity-50"
						disabled={
							pending || !accepted || (side === "sell" && !canSell)
						}
						onClick={() => void onTrade()}
					>
						{!accepted
							? "Accept terms to trade"
							: pending
								? "Building…"
								: side === "buy"
									? `Buy $${symbol} · ${feeLabel} fee`
									: `Sell $${symbol} · ${feeLabel} fee`}
					</button>
					{hint ? (
						<p className="text-[10px] text-muted-foreground break-all">
							{hint}
						</p>
					) : null}
				</div>
			) : null}
		</div>
	);
}
