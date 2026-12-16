import {
	createFileRoute,
	redirect,
	useNavigate,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useWallet } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import { z } from "zod";
import { AppShell } from "#/components/shell/AppShell";
import {
	CreateWalletLink,
	WalletConnectButton,
} from "#/components/wallet/WalletConnectButton";
import { BUY_DISCLAIMER_FULL } from "#/lib/buyDisclaimer";
import { moneyUsd } from "#/lib/outbreakDesk";
import { needsProfileHandle } from "#/lib/profileName";
import type { NoticePrefs } from "#/lib/notices";
import {
	deletePushSubscriptionFn,
	listNoticesFn,
	saveNoticePrefsFn,
	savePushSubscriptionFn,
} from "#/server/notices";
import { PositionChart } from "#/components/account/PositionChart";
import { DeskBuyPanel } from "#/components/pulse/DeskBuyPanel";
import {
	getLinkedWalletFn,
	linkWalletFn,
	listDeskHoldingsFn,
	unlinkWalletFn,
} from "#/server/swap";
import type { DeskPosition, DeskTradeRow } from "#/data/queries/deskTrades";
import type { DeskHolding } from "#/modules/swap/walletHoldings";
import { cn } from "#/lib/cn";

const searchSchema = z.object({
	tab: z
		.enum(["account", "settings"])
		.default("account")
		.catch("account"),
});

const NOTICE_CHOICES = [
	["near", "Early", "R₀ getting close to 1"],
	["forming", "Forming", "R₀ crossed 1"],
	["outbreak", "Outbreak", "R₀ crossed 2"],
	["reach", "X 50k", "Impressions on X"],
	["messages", "Messages", "From hastur"],
] as const;

const DEFAULT_PREFS: NoticePrefs = {
	near: true,
	forming: true,
	outbreak: true,
	reach: true,
	messages: true,
	mail: false,
};

export const Route = createFileRoute("/account")({
	validateSearch: searchSchema,
	beforeLoad: async () => {
		const { getAdminSessionFn } = await import("#/server/auth");
		const session = await getAdminSessionFn();
		if (!session) throw redirect({ to: "/login" });
		if (needsProfileHandle(session)) {
			throw redirect({ to: "/onboarding" });
		}
		return { session };
	},
	component: AccountPage,
});

function keyBytes(value: string): Uint8Array {
	const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
	const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + pad;
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function AccountPage() {
	const { tab } = Route.useSearch();
	const navigate = useNavigate({ from: "/account" });

	return (
		<AppShell>
			<main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 md:px-6">
				<h1 className="font-display text-2xl text-foreground">Account</h1>
				<p className="mt-1 text-sm text-muted-foreground">
					Desk positions with cost-basis PnL, charts, and notification
					settings.
				</p>
				<div className="mt-6 flex gap-2 border-b border-white/10 pb-px">
					{(
						[
							["account", "Account"],
							["settings", "Settings"],
						] as const
					).map(([id, label]) => (
						<button
							key={id}
							type="button"
							className={cn(
								"px-3 py-2 text-sm font-semibold transition-colors",
								tab === id
									? "border-b-2 border-brand text-brand"
									: "text-muted-foreground hover:text-foreground",
							)}
							onClick={() =>
								void navigate({ search: { tab: id }, replace: true })
							}
						>
							{label}
						</button>
					))}
				</div>
				<div className="mt-6">
					{tab === "settings" ? <SettingsTab /> : <AccountTab />}
				</div>
			</main>
		</AppShell>
	);
}

function formatAge(iso: string | null): string {
	if (!iso) return "—";
	const ms = Date.now() - Date.parse(iso);
	if (!Number.isFinite(ms) || ms < 0) return "—";
	const h = Math.floor(ms / 3_600_000);
	if (h < 24) return `${Math.max(1, h)}h ago`;
	const d = Math.floor(h / 24);
	return `${d}d ago`;
}

function formatWhen(iso: string | null): string {
	if (!iso) return "—";
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) return "—";
	return new Date(ms).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

function shortWallet(addr: string) {
	return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

function tradeSol(t: DeskTradeRow): number {
	const sol = Number(t.sol_atomic) / 1e9;
	return Number.isFinite(sol) && sol > 0 ? sol : 0;
}

function tradeFillUsd(t: DeskTradeRow): number | null {
	if (t.price_usd != null && Number.isFinite(t.price_usd) && t.price_usd > 0) {
		return t.price_usd;
	}
	return null;
}

function tradeDetail(t: DeskTradeRow): string {
	const parts: string[] = [];
	if (t.qty_ui > 0) {
		parts.push(
			t.qty_ui < 1
				? t.qty_ui.toPrecision(4)
				: t.qty_ui.toLocaleString(undefined, { maximumFractionDigits: 4 }),
		);
	}
	const sol = tradeSol(t);
	if (sol > 0) {
		parts.push(`${sol.toFixed(4)} SOL`);
	}
	const fill = tradeFillUsd(t);
	if (fill != null) {
		parts.push(
			`@ $${fill < 0.01 ? fill.toPrecision(3) : fill.toFixed(4)} fill`,
		);
	}
	return parts.join(" · ");
}

function AccountTab() {
	const { publicKey, connected, disconnect } = useWallet();
	const loadHoldings = useServerFn(listDeskHoldingsFn);
	const loadLinked = useServerFn(getLinkedWalletFn);
	const saveLinked = useServerFn(linkWalletFn);
	const clearLinked = useServerFn(unlinkWalletFn);
	const [holdings, setHoldings] = useState<DeskHolding[]>([]);
	const [positions, setPositions] = useState<DeskPosition[]>([]);
	const [trades, setTrades] = useState<DeskTradeRow[]>([]);
	const [solUi, setSolUi] = useState(0);
	const [solPriceUsd, setSolPriceUsd] = useState<number | null>(null);
	const [linkedWallet, setLinkedWallet] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	/** Chart close at buy time — drives green/red (not drifted fill). */
	const [chartBuyByMint, setChartBuyByMint] = useState<
		Record<string, number>
	>({});
	/** Chart tip / live spot from PositionChart — keeps “now” = yellow line end. */
	const [chartSpotByMint, setChartSpotByMint] = useState<
		Record<string, number>
	>({});

	const viewingWallet =
		connected && publicKey
			? publicKey.toBase58()
			: linkedWallet;

	const readOnly = Boolean(viewingWallet && !(connected && publicKey));

	async function refreshHoldings(owner?: string | null) {
		const wallet = owner ?? viewingWallet;
		if (!wallet) {
			setHoldings([]);
			setPositions([]);
			setTrades([]);
			setSolUi(0);
			setSolPriceUsd(null);
			setError(null);
			return;
		}
		setLoading(true);
		try {
			const res = await loadHoldings({
				data: { owner: wallet },
			});
			setHoldings(res.holdings);
			setPositions(res.positions ?? []);
			setTrades(res.trades ?? []);
			setSolUi(res.solUi);
			setSolPriceUsd(res.solPriceUsd ?? null);
			if (res.linkedWallet) setLinkedWallet(res.linkedWallet);
			setError(res.error);
		} catch {
			setError("Could not load holdings");
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				if (connected && publicKey) {
					const addr = publicKey.toBase58();
					await saveLinked({ data: { wallet: addr } });
					if (cancelled) return;
					setLinkedWallet(addr);
					await refreshHoldings(addr);
					return;
				}
				const linked = await loadLinked();
				if (cancelled) return;
				setLinkedWallet(linked.wallet);
				if (linked.wallet) await refreshHoldings(linked.wallet);
			} catch {
				if (!cancelled && connected && publicKey) {
					await refreshHoldings(publicKey.toBase58());
				}
			}
		})();
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [connected, publicKey?.toBase58()]);

	const posByMint = new Map(
		positions.map((p) => [p.mint.toLowerCase(), p] as const),
	);

	let totalValue = 0;
	let totalCostUsd = 0;
	for (const h of holdings) {
		if (h.valueUsd != null) totalValue += h.valueUsd;
		const pos = posByMint.get(h.mint.toLowerCase());
		const chartBuy = chartBuyByMint[h.mint.toLowerCase()];
		const entry = chartBuy ?? pos?.avgCostUsdPerToken;
		if (entry != null && h.uiAmount > 0) {
			totalCostUsd += entry * h.uiAmount;
		} else if (pos && solPriceUsd != null) {
			totalCostUsd += pos.costBasisSol * solPriceUsd;
		}
	}
	const portfolioPnlPct =
		totalCostUsd > 0 ? ((totalValue - totalCostUsd) / totalCostUsd) * 100 : null;

	return (
		<div className="space-y-6">
			<section className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-black/50 via-brand/5 to-black/40 p-5">
				<div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-brand/10 blur-3xl" />
				<p className="text-[10px] font-bold tracking-[0.14em] text-muted-foreground uppercase">
					Portfolio
				</p>
				{!viewingWallet ? (
					<div className="mt-4 space-y-3">
						<p className="text-sm text-muted-foreground">
							Connect once — we save the address to your Hastur account so
							holdings show on other devices. You still reconnect to trade.
						</p>
						<div className="flex flex-wrap items-center gap-3">
							<WalletConnectButton />
							<CreateWalletLink />
						</div>
					</div>
				) : (
					<div className="mt-3 flex flex-wrap items-end justify-between gap-4">
						<div>
							<p className="num text-3xl font-semibold tracking-tight text-foreground">
								{moneyUsd(totalValue)}
							</p>
							<p className="mt-1 text-[11px] text-muted-foreground">
								Desk mark · SOL{" "}
								<span className="num text-foreground">{solUi.toFixed(4)}</span>
								{portfolioPnlPct != null ? (
									<span
										className={cn(
											"ml-2 num font-semibold",
											portfolioPnlPct >= 0
												? "text-emerald-400"
												: "text-rose-400",
										)}
									>
										{portfolioPnlPct >= 0 ? "+" : ""}
										{portfolioPnlPct.toFixed(1)}% unrealized
									</span>
								) : (
									<span className="ml-2">
										PnL after first Desk trades
									</span>
								)}
							</p>
							<p className="mt-1 num text-[10px] text-muted-foreground">
								{shortWallet(viewingWallet)}
								{readOnly ? " · linked · reconnect to trade" : " · connected"}
							</p>
						</div>
						<div className="flex flex-wrap items-center gap-2">
							{readOnly ? <WalletConnectButton /> : null}
							<button
								type="button"
								className="btn-glass text-xs"
								disabled={loading}
								onClick={() => void refreshHoldings()}
							>
								{loading ? "Refreshing…" : "Refresh"}
							</button>
							{connected ? (
								<button
									type="button"
									className="btn-glass text-xs"
									onClick={() => void disconnect()}
								>
									Disconnect
								</button>
							) : linkedWallet ? (
								<button
									type="button"
									className="btn-glass text-xs"
									onClick={() =>
										void clearLinked().then(() => {
											setLinkedWallet(null);
											setHoldings([]);
											setPositions([]);
											setTrades([]);
										})
									}
								>
									Unlink wallet
								</button>
							) : null}
						</div>
					</div>
				)}
				<details className="mt-4 max-w-2xl group">
					<summary className="cursor-pointer list-none text-[10px] font-semibold text-muted-foreground hover:text-foreground">
						Desk trade terms
						<span className="ml-1 font-normal opacity-70 group-open:hidden">
							· expand
						</span>
					</summary>
					<p className="mt-2 text-[10px] leading-relaxed text-muted-foreground whitespace-pre-line">
						{BUY_DISCLAIMER_FULL}
					</p>
				</details>
			</section>

			<section className="space-y-3">
				<div className="flex items-end justify-between gap-3 px-1">
					<div>
						<p className="text-[10px] font-bold tracking-[0.14em] text-muted-foreground uppercase">
							Positions
						</p>
						<p className="mt-1 text-[10px] text-muted-foreground">
							Price chart + separate traction bars · Desk buy/sell log
						</p>
					</div>
				</div>
				{!viewingWallet ? (
					<p className="px-1 text-sm text-muted-foreground">
						Connect a wallet to link it to this account.
					</p>
				) : loading && holdings.length === 0 ? (
					<p className="px-1 text-sm text-muted-foreground">Loading…</p>
				) : error ? (
					<p className="px-1 text-[11px] text-rose-200">{error}</p>
				) : holdings.length === 0 ? (
					<p className="px-1 text-sm text-muted-foreground">
						No verified Desk holdings yet
					</p>
				) : (
					<ul className="space-y-3">
						{holdings.map((h, i) => {
							const mintKey = h.mint.toLowerCase();
							const pos = posByMint.get(mintKey);
							const fillUsd = pos?.avgCostUsdPerToken ?? null;
							const chartBuy = chartBuyByMint[mintKey] ?? null;
							const chartSpot = chartSpotByMint[mintKey] ?? null;
							// PnL vs market at buy time (matches circle on chart).
							const entryUsd = chartBuy ?? fillUsd;
							// Prefer chart tip (includes live spot) so header matches the line.
							const nowUsd = chartSpot ?? h.priceUsd;
							const pnlPct =
								entryUsd != null &&
								entryUsd > 0 &&
								nowUsd != null &&
								nowUsd > 0
									? ((nowUsd - entryUsd) / entryUsd) * 100
									: null;
							const spotSol =
								nowUsd != null &&
								solPriceUsd != null &&
								solPriceUsd > 0
									? nowUsd / solPriceUsd
									: null;
							const priceTone =
								pnlPct == null
									? "text-muted-foreground"
									: pnlPct >= 0
										? "text-emerald-400"
										: "text-rose-400";
							const mintTrades =
								pos?.trades ??
								trades.filter(
									(t) => t.mint.toLowerCase() === h.mint.toLowerCase(),
								);
							const markers = mintTrades.map((t) => ({
								t: Date.parse(t.created_at),
								side: t.side as "buy" | "sell",
								detail: tradeDetail(t),
								priceUsd: tradeFillUsd(t),
							}));
							const costUsd =
								entryUsd != null && h.uiAmount > 0
									? entryUsd * h.uiAmount
									: pos && solPriceUsd != null
										? pos.costBasisSol * solPriceUsd
										: null;
							return (
								<li
									key={h.mint}
									className="animate-in fade-in slide-in-from-bottom-2 rounded-2xl border border-white/10 bg-black/30 p-4"
									style={{ animationDelay: `${i * 40}ms` }}
								>
									<div className="flex flex-wrap items-start justify-between gap-3">
										<div className="flex min-w-0 items-center gap-3">
											{h.imageUrl ? (
												<img
													src={h.imageUrl}
													alt=""
													className="h-9 w-9 rounded-full"
												/>
											) : (
												<span className="h-9 w-9 rounded-full bg-white/10" />
											)}
											<div className="min-w-0">
												<p className="font-semibold text-foreground">
													${h.symbol}
													{h.rank != null ? (
														<span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
															#{h.rank}
														</span>
													) : null}
												</p>
												<p className="num text-xs text-muted-foreground">
													{h.uiAmount < 1
														? h.uiAmount.toPrecision(4)
														: h.uiAmount.toLocaleString(undefined, {
																maximumFractionDigits: 4,
															})}
													{nowUsd != null && Number.isFinite(nowUsd) ? (
														<span className={cn("font-medium", priceTone)}>
															{" · "}
															{nowUsd < 0.01
																? `$${nowUsd.toPrecision(3)}`
																: `$${nowUsd.toFixed(4)}`}
															{spotSol != null ? (
																<>
																	{" "}
																	({spotSol.toPrecision(3)} SOL)
																</>
															) : null}
														</span>
													) : null}
													{h.valueUsd != null ? (
														<span
															className={cn(
																"text-muted-foreground/70",
																pnlPct != null &&
																	(pnlPct >= 0
																		? "text-emerald-400/80"
																		: "text-rose-400/80"),
															)}
														>
															{" · "}
															worth {moneyUsd(h.valueUsd)}
														</span>
													) : null}
												</p>
												<p className="mt-0.5 text-[10px] text-muted-foreground">
													First buy{" "}
													<span className="text-foreground">
														{formatWhen(pos?.firstBuyAt ?? null)}
													</span>
													<span className="ml-1">
														({formatAge(pos?.firstBuyAt ?? null)})
													</span>
													{pnlPct != null ? (
														<span
															className={cn(
																"ml-2 num font-semibold",
																pnlPct >= 0
																	? "text-emerald-400"
																	: "text-rose-400",
															)}
														>
															{pnlPct >= 0 ? "+" : ""}
															{pnlPct.toFixed(1)}%
														</span>
													) : (
														<span className="ml-2">No ledger basis yet</span>
													)}
												</p>
												{pos && entryUsd != null ? (
													<p className="mt-0.5 num text-[10px] text-muted-foreground">
														Bought @{" "}
														{entryUsd < 0.01
															? `$${entryUsd.toPrecision(3)}`
															: `$${entryUsd.toFixed(4)}`}
														{fillUsd != null &&
														chartBuy != null &&
														Math.abs(fillUsd - chartBuy) / chartBuy > 0.002 ? (
															<span className="text-muted-foreground/70">
																{" "}
																(fill{" "}
																{fillUsd < 0.01
																	? `$${fillUsd.toPrecision(3)}`
																	: `$${fillUsd.toFixed(4)}`}
																)
															</span>
														) : null}
														{nowUsd != null ? (
															<span className={cn("ml-1", priceTone)}>
																→ now{" "}
																{nowUsd < 0.01
																	? `$${nowUsd.toPrecision(3)}`
																	: `$${nowUsd.toFixed(4)}`}
															</span>
														) : null}
													</p>
												) : pos && costUsd != null ? (
													<p className="mt-0.5 num text-[10px] text-muted-foreground">
														Cost {moneyUsd(costUsd)}
													</p>
												) : null}
											</div>
										</div>
										{connected ? (
											<DeskBuyPanel
												symbol={h.symbol}
												mint={h.mint}
												compact
												sellBalance={{
													amount: String(h.amount),
													decimals: h.decimals,
													uiAmount: h.uiAmount,
												}}
											/>
										) : (
											<p className="text-[10px] text-muted-foreground">
												Reconnect to buy/sell
											</p>
										)}
									</div>
									<div className="mt-3 border-t border-white/5 pt-3">
										<PositionChart
											mint={h.mint}
											symbol={h.symbol}
											spotPriceUsd={h.priceUsd}
											onBuyChartPrice={(p) => {
												setChartBuyByMint((prev) => {
													if (p == null) {
														if (!(mintKey in prev)) return prev;
														const next = { ...prev };
														delete next[mintKey];
														return next;
													}
													if (prev[mintKey] === p) return prev;
													return { ...prev, [mintKey]: p };
												});
											}}
											onChartSpot={(p) => {
												setChartSpotByMint((prev) => {
													if (p == null) {
														if (!(mintKey in prev)) return prev;
														const next = { ...prev };
														delete next[mintKey];
														return next;
													}
													if (prev[mintKey] === p) return prev;
													return { ...prev, [mintKey]: p };
												});
											}}
											markers={markers.filter((m) =>
												Number.isFinite(m.t),
											)}
										/>
									</div>
								</li>
							);
						})}
					</ul>
				)}
			</section>
		</div>
	);
}

function SettingsTab() {
	const [prefs, setPrefs] = useState<NoticePrefs>(DEFAULT_PREFS);
	const [push, setPush] = useState(false);
	const [vapid, setVapid] = useState<string | null>(null);
	const [hint, setHint] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const loadNotices = useServerFn(listNoticesFn);
	const savePrefs = useServerFn(saveNoticePrefsFn);
	const saveSub = useServerFn(savePushSubscriptionFn);
	const dropSub = useServerFn(deletePushSubscriptionFn);

	useEffect(() => {
		let cancelled = false;
		loadNotices()
			.then((next) => {
				if (cancelled) return;
				setPrefs(next.prefs);
				setPush(next.push);
				setVapid(next.vapidPublicKey);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [loadNotices]);

	async function togglePref(key: keyof NoticePrefs) {
		const next = { ...prefs, [key]: !prefs[key] };
		setPrefs(next);
		try {
			await savePrefs({ data: next });
		} catch {
			setPrefs(prefs);
		}
	}

	async function turnOn() {
		setHint(null);
		if (!vapid) {
			setHint("Browser push is not configured on this server yet.");
			return;
		}
		if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
			setHint("This browser cannot receive push notifications.");
			return;
		}
		setBusy(true);
		try {
			const registration = await navigator.serviceWorker.register("/sw.js");
			const permission = await Notification.requestPermission();
			if (permission !== "granted") {
				setHint(
					"Browser permission was not granted. You can allow it in the site settings.",
				);
				return;
			}
			const existing = await registration.pushManager.getSubscription();
			const subscription =
				existing ??
				(await registration.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: keyBytes(vapid) as BufferSource,
				}));
			const json = subscription.toJSON();
			if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
				setHint("The browser did not return a push subscription.");
				return;
			}
			await saveSub({
				data: {
					endpoint: json.endpoint,
					p256dh: json.keys.p256dh,
					auth: json.keys.auth,
				},
			});
			await savePrefs({ data: prefs });
			setPush(true);
		} catch (error) {
			setHint(
				error instanceof Error
					? error.message
					: "Could not turn on notifications.",
			);
		} finally {
			setBusy(false);
		}
	}

	async function turnOff() {
		setBusy(true);
		setHint(null);
		try {
			const registration =
				await navigator.serviceWorker.getRegistration("/sw.js");
			const subscription = await registration?.pushManager.getSubscription();
			const endpoint = subscription?.endpoint;
			await subscription?.unsubscribe();
			if (endpoint) await dropSub({ data: { endpoint } });
			setPush(false);
		} catch (error) {
			setHint(
				error instanceof Error
					? error.message
					: "Could not turn off notifications.",
			);
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="rounded-2xl border border-white/10 bg-black/25 p-4">
			<p className="text-[10px] font-bold tracking-[0.14em] text-muted-foreground uppercase">
				Notifications
			</p>
			{push ? (
				<button
					type="button"
					className="mt-3 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
					disabled={busy}
					onClick={() => void turnOff()}
				>
					Browser alerts are on
				</button>
			) : (
				<button
					type="button"
					className="btn-amber mt-3 text-[11px] tracking-wide"
					disabled={busy}
					onClick={() => void turnOn()}
				>
					{busy ? "Turning on…" : "Turn on browser alerts"}
				</button>
			)}
			{hint ? (
				<p className="mt-2 text-[11px] text-rose-200">{hint}</p>
			) : null}
			<ul className="mt-4 space-y-2">
				{NOTICE_CHOICES.map(([key, label, detail]) => (
					<li key={key}>
						<label className="flex items-start gap-2 text-[12px] text-foreground">
							<input
								type="checkbox"
								className="mt-0.5 accent-brand"
								checked={prefs[key]}
								onChange={() => void togglePref(key)}
							/>
							<span>
								{label}
								<span className="mt-0.5 block text-[11px] text-muted-foreground">
									{detail}
								</span>
							</span>
						</label>
					</li>
				))}
			</ul>
		</section>
	);
}
