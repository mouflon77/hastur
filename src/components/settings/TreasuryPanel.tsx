import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
	createAssociatedTokenAccountIdempotentInstruction,
	createCloseAccountInstruction,
	createInitializeAccountInstruction,
	createTransferInstruction,
	getAssociatedTokenAddressSync,
	NATIVE_MINT,
	TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
	Keypair,
	PublicKey,
	SystemProgram,
	Transaction,
} from "@solana/web3.js";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState, useTransition } from "react";
import type { AdminSession } from "#/data/adminTypes";
import { cn } from "#/lib/cn";
import { WalletConnectButton } from "#/components/wallet/WalletConnectButton";
import {
	assertTreasuryWithdrawWalletFn,
	getTreasuryOverviewFn,
	setPlatformFeeBpsFn,
	type TreasuryOverview,
	type TreasurySignature,
} from "#/server/treasury";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function shortAddr(addr: string) {
	return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

function solscanTx(sig: string) {
	return `https://solscan.io/tx/${sig}`;
}

function solscanAccount(addr: string) {
	return `https://solscan.io/account/${addr}`;
}

async function copyText(value: string) {
	try {
		await navigator.clipboard.writeText(value);
		return true;
	} catch {
		return false;
	}
}

function dayStartIso(d: string): number | null {
	if (!d) return null;
	const t = Date.parse(`${d}T00:00:00`);
	return Number.isFinite(t) ? t / 1000 : null;
}

function dayEndIso(d: string): number | null {
	if (!d) return null;
	const t = Date.parse(`${d}T23:59:59`);
	return Number.isFinite(t) ? t / 1000 : null;
}

function filterSignatures(
	rows: TreasurySignature[],
	opts: {
		from: string;
		to: string;
		address: string;
		source: string;
		person: string;
	},
): TreasurySignature[] {
	const fromSec = dayStartIso(opts.from);
	const toSec = dayEndIso(opts.to);
	const q = opts.address.trim().toLowerCase();
	const person = opts.person.trim().toLowerCase();
	return rows.filter((row) => {
		if (opts.source && opts.source !== "all" && row.source !== opts.source) {
			return false;
		}
		if (fromSec != null && (row.blockTime == null || row.blockTime < fromSec)) {
			return false;
		}
		if (toSec != null && (row.blockTime == null || row.blockTime > toSec)) {
			return false;
		}
		if (q) {
			const hay = [
				row.signature,
				row.source,
				...row.accounts,
				row.summary ?? "",
			]
				.join(" ")
				.toLowerCase();
			if (!hay.includes(q)) return false;
		}
		if (person) {
			const t = row.trader;
			if (!t) return false;
			const hay = [t.handle ?? "", t.email, t.wallet, t.symbol, t.side]
				.join(" ")
				.toLowerCase();
			if (!hay.includes(person)) return false;
		}
		return true;
	});
}

export function TreasuryPanel({ session }: { session: AdminSession }) {
	const isSuper = session.role === "super";
	const load = useServerFn(getTreasuryOverviewFn);
	const saveFee = useServerFn(setPlatformFeeBpsFn);
	const assertWallet = useServerFn(assertTreasuryWithdrawWalletFn);
	const { connection } = useConnection();
	const { publicKey, connected, sendTransaction } = useWallet();
	const { setVisible } = useWalletModal();

	const [overview, setOverview] = useState<TreasuryOverview | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [hint, setHint] = useState<string | null>(null);
	const [feeInput, setFeeInput] = useState("40");
	const [pending, start] = useTransition();

	const [dest, setDest] = useState("");
	const [asset, setAsset] = useState<"sol" | "wsol" | "usdc" | "unwrap">("sol");
	const [amount, setAmount] = useState("");
	const [txSig, setTxSig] = useState<string | null>(null);

	const [txFrom, setTxFrom] = useState("");
	const [txTo, setTxTo] = useState("");
	const [txAddress, setTxAddress] = useState("");
	const [txSource, setTxSource] = useState("all");
	const [txPerson, setTxPerson] = useState("");

	function refresh() {
		setError(null);
		start(async () => {
			try {
				const next = await load();
				setOverview(next);
				setFeeInput(String(next.feeBps));
				if (next.error) setError(next.error);
			} catch (e) {
				setError(e instanceof Error ? e.message : "Could not load treasury");
			}
		});
	}

	useEffect(() => {
		refresh();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const filteredTxs = useMemo(
		() =>
			filterSignatures(overview?.signatures ?? [], {
				from: txFrom,
				to: txTo,
				address: txAddress,
				source: txSource,
				person: txPerson,
			}),
		[overview?.signatures, txFrom, txTo, txAddress, txSource, txPerson],
	);

	function onSaveFee(e: React.FormEvent) {
		e.preventDefault();
		setHint(null);
		setError(null);
		const feeBps = Math.floor(Number(feeInput));
		if (!Number.isFinite(feeBps) || feeBps < 0 || feeBps > 10_000) {
			setError("Fee BPS must be 0–10000");
			return;
		}
		start(async () => {
			try {
				const res = await saveFee({ data: { feeBps } });
				setFeeInput(String(res.feeBps));
				setOverview((prev) =>
					prev ? { ...prev, feeBps: res.feeBps } : prev,
				);
				setHint(`Platform fee set to ${(res.feeBps / 100).toFixed(2)}%`);
			} catch (err) {
				setError(err instanceof Error ? err.message : "Could not save fee");
			}
		});
	}

	async function onWithdraw(e: React.FormEvent) {
		e.preventDefault();
		setHint(null);
		setError(null);
		setTxSig(null);
		if (!isSuper) {
			setError("Only super admin can withdraw");
			return;
		}
		if (!connected || !publicKey) {
			setVisible(true);
			setError("Connect the treasury Phantom wallet first");
			return;
		}
		const uiAmount = Number(amount);
		if (!Number.isFinite(uiAmount) || uiAmount <= 0) {
			setError("Enter a positive amount");
			return;
		}

		start(async () => {
			try {
				const check = await assertWallet({
					data: { fromWallet: publicKey.toBase58() },
				});
				if (!check.ok) {
					setError(check.error);
					return;
				}

				const tx = new Transaction();
				const from = publicKey;

				if (asset === "unwrap") {
					// Partial unwrap: move WSOL into a temp token account, close → SOL to owner.
					if (!check.wsolAta) {
						setError("WSOL fee ATA is not configured");
						return;
					}
					const sourceAta = new PublicKey(check.wsolAta);
					const temp = Keypair.generate();
					const lamportsForAccount =
						await connection.getMinimumBalanceForRentExemption(165);
					const raw = BigInt(Math.round(uiAmount * 1e9));
					tx.add(
						SystemProgram.createAccount({
							fromPubkey: from,
							newAccountPubkey: temp.publicKey,
							lamports: lamportsForAccount,
							space: 165,
							programId: TOKEN_PROGRAM_ID,
						}),
					);
					tx.add(
						createInitializeAccountInstruction(
							temp.publicKey,
							NATIVE_MINT,
							from,
							TOKEN_PROGRAM_ID,
						),
					);
					tx.add(
						createTransferInstruction(
							sourceAta,
							temp.publicKey,
							from,
							raw,
							[],
							TOKEN_PROGRAM_ID,
						),
					);
					tx.add(
						createCloseAccountInstruction(
							temp.publicKey,
							from,
							from,
							[],
							TOKEN_PROGRAM_ID,
						),
					);

					const { blockhash, lastValidBlockHeight } =
						await connection.getLatestBlockhash("confirmed");
					tx.recentBlockhash = blockhash;
					tx.feePayer = from;
					tx.partialSign(temp);
					const signature = await sendTransaction(tx, connection, {
						skipPreflight: false,
						preflightCommitment: "confirmed",
						signers: [temp],
					});
					await connection.confirmTransaction(
						{ signature, blockhash, lastValidBlockHeight },
						"confirmed",
					);
					setTxSig(signature);
					setHint(`Unwrapped ${uiAmount} WSOL → SOL · ${shortAddr(signature)}`);
					setAmount("");
					const next = await load();
					setOverview(next);
					return;
				}

				let destPk: PublicKey;
				try {
					destPk = new PublicKey(dest.trim());
				} catch {
					setError("Invalid destination address");
					return;
				}

				if (asset === "sol") {
					const lamports = Math.round(uiAmount * 1e9);
					tx.add(
						SystemProgram.transfer({
							fromPubkey: from,
							toPubkey: destPk,
							lamports,
						}),
					);
				} else {
					const mintStr = asset === "wsol" ? WSOL_MINT : USDC_MINT;
					const sourceAtaStr =
						asset === "wsol" ? check.wsolAta : check.usdcAta;
					if (!sourceAtaStr) {
						setError(`Fee ATA for ${asset.toUpperCase()} is not configured`);
						return;
					}
					const mint = new PublicKey(mintStr);
					const sourceAta = new PublicKey(sourceAtaStr);
					const destAta = getAssociatedTokenAddressSync(
						mint,
						destPk,
						false,
						TOKEN_PROGRAM_ID,
					);
					const decimals = asset === "wsol" ? 9 : 6;
					const raw = BigInt(Math.round(uiAmount * 10 ** decimals));
					tx.add(
						createAssociatedTokenAccountIdempotentInstruction(
							from,
							destAta,
							destPk,
							mint,
							TOKEN_PROGRAM_ID,
						),
					);
					tx.add(
						createTransferInstruction(
							sourceAta,
							destAta,
							from,
							raw,
							[],
							TOKEN_PROGRAM_ID,
						),
					);
				}

				const { blockhash, lastValidBlockHeight } =
					await connection.getLatestBlockhash("confirmed");
				tx.recentBlockhash = blockhash;
				tx.feePayer = from;
				const signature = await sendTransaction(tx, connection, {
					skipPreflight: false,
					preflightCommitment: "confirmed",
				});
				await connection.confirmTransaction(
					{ signature, blockhash, lastValidBlockHeight },
					"confirmed",
				);
				setTxSig(signature);
				setHint(`Sent · ${shortAddr(signature)}`);
				setAmount("");
				const next = await load();
				setOverview(next);
			} catch (err) {
				setError(err instanceof Error ? err.message : "Withdraw failed");
			}
		});
	}

	const solUi =
		overview?.solLamports != null ? overview.solLamports / 1e9 : null;
	const feePct =
		overview != null
			? `${(overview.feeBps / 100).toFixed(overview.feeBps % 100 === 0 ? 1 : 2)}%`
			: "—";

	return (
		<div className="space-y-6">
			<section className="panel space-y-4 p-5 md:p-6">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div>
						<h2 className="text-sm font-semibold text-foreground">
							Platform fee
						</h2>
						<p className="mt-1 text-xs text-muted-foreground">
							Jupiter takes this BPS into Hastur fee ATAs on each Desk
							swap. Override lives in D1; wrangler is the fallback.
						</p>
					</div>
					<button
						type="button"
						className="btn-glass text-xs"
						disabled={pending}
						onClick={() => refresh()}
					>
						Refresh
					</button>
				</div>
				<form
					onSubmit={onSaveFee}
					className="flex flex-wrap items-end gap-3"
				>
					<label className="space-y-1 text-xs">
						<span className="text-muted-foreground">Fee (BPS)</span>
						<input
							type="number"
							min={0}
							max={10_000}
							step={1}
							value={feeInput}
							onChange={(e) => setFeeInput(e.target.value)}
							className="block w-28 rounded-lg border border-white/10 bg-black/40 px-3 py-2 num text-sm text-foreground"
						/>
					</label>
					<button
						type="submit"
						className="btn-brand text-xs"
						disabled={pending}
					>
						Save fee
					</button>
					<p className="pb-2 text-xs text-muted-foreground">
						Active {feePct} ({overview?.feeBps ?? "—"} bps)
					</p>
				</form>
			</section>

			<section className="panel space-y-4 p-5 md:p-6">
				<div>
					<h2 className="text-sm font-semibold text-foreground">Balances</h2>
					<p className="mt-1 text-xs text-muted-foreground">
						Owner wallet and fee ATAs. Deposit by sending to these
						addresses — no server key.
					</p>
				</div>
				{overview ? (
					<div className="grid gap-3 sm:grid-cols-3">
						<div className="rounded-xl border border-white/10 bg-black/30 p-3">
							<p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
								SOL
							</p>
							<p className="num mt-1 text-lg text-foreground">
								{solUi != null ? solUi.toFixed(4) : "—"}
							</p>
							<p className="mt-1 text-[10px] text-muted-foreground">
								Native balance on owner
							</p>
						</div>
						<div className="rounded-xl border border-white/10 bg-black/30 p-3">
							<p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
								WSOL
							</p>
							<p className="num mt-1 text-lg text-foreground">
								{overview.wsolUi != null
									? overview.wsolUi.toFixed(4)
									: "—"}
							</p>
							<p className="mt-1 text-[10px] leading-snug text-muted-foreground">
								Wrapped SOL — same value as SOL (1:1), SPL form Jupiter
								needs for fee routing. Not a test token.
							</p>
						</div>
						<div className="rounded-xl border border-white/10 bg-black/30 p-3">
							<p className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
								USDC
							</p>
							<p className="num mt-1 text-lg text-foreground">
								{overview.usdcUi != null
									? overview.usdcUi.toFixed(2)
									: "—"}
							</p>
							<p className="mt-1 text-[10px] text-muted-foreground">
								Stable fee ATA when routes settle in USDC
							</p>
						</div>
					</div>
				) : (
					<p className="text-sm text-muted-foreground">Loading…</p>
				)}

				<details className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
					<summary className="cursor-pointer text-xs font-semibold text-foreground">
						What is WSOL / how do I convert?
					</summary>
					<p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
						WSOL is Wrapped SOL: SOL locked in an SPL token account so
						programs (including Jupiter platform fees) can treat it like a
						token. <strong className="text-foreground">1 WSOL = 1 SOL</strong>.
						Unwrap back to native SOL with the withdraw action below, or send
						WSOL to another wallet and unwrap in Phantom. To get USDC, swap
						WSOL/SOL on Jupiter (or withdraw then swap) — not automatic.
					</p>
				</details>

				<ul className="space-y-2 text-xs">
					{(
						[
							["Owner", overview?.owner],
							["WSOL fee ATA", overview?.wsolAta],
							["USDC fee ATA", overview?.usdcAta],
						] as const
					).map(([label, addr]) => (
						<li
							key={label}
							className="flex flex-wrap items-center gap-2 rounded-lg border border-white/8 bg-black/20 px-3 py-2"
						>
							<span className="w-28 shrink-0 text-muted-foreground">
								{label}
							</span>
							{addr ? (
								<>
									<a
										href={solscanAccount(addr)}
										target="_blank"
										rel="noreferrer"
										className="num min-w-0 flex-1 truncate text-foreground hover:text-brand"
									>
										{addr}
									</a>
									<button
										type="button"
										className="btn-glass text-[10px]"
										onClick={() =>
											void copyText(addr).then((ok) =>
												setHint(ok ? `Copied ${label}` : "Copy failed"),
											)
										}
									>
										Copy
									</button>
								</>
							) : (
								<span className="text-muted-foreground">Not set</span>
							)}
						</li>
					))}
				</ul>
			</section>

			{isSuper ? (
				<section className="panel space-y-4 p-5 md:p-6">
					<div>
						<h2 className="text-sm font-semibold text-foreground">
							Withdraw
						</h2>
						<p className="mt-1 text-xs text-muted-foreground">
							Connect the dedicated treasury Phantom (seed imported as its
							own profile). Server never holds the key — you sign in the
							wallet.
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<WalletConnectButton />
						{connected && publicKey ? (
							<span className="num text-[11px] text-muted-foreground">
								{shortAddr(publicKey.toBase58())}
								{overview?.owner &&
								publicKey.toBase58() === overview.owner
									? " · treasury"
									: " · not treasury owner"}
							</span>
						) : null}
					</div>
					<form onSubmit={onWithdraw} className="grid gap-3 sm:grid-cols-2">
						{asset !== "unwrap" ? (
							<label className="space-y-1 text-xs sm:col-span-2">
								<span className="text-muted-foreground">Destination</span>
								<input
									value={dest}
									onChange={(e) => setDest(e.target.value)}
									placeholder="Recipient pubkey"
									className="block w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 num text-sm text-foreground"
								/>
							</label>
						) : (
							<p className="text-[11px] text-muted-foreground sm:col-span-2">
								Unwrap credits native SOL on the treasury owner — no
								destination needed. Fee ATA stays open for Jupiter.
							</p>
						)}
						<label className="space-y-1 text-xs">
							<span className="text-muted-foreground">Asset</span>
							<select
								value={asset}
								onChange={(e) =>
									setAsset(
										e.target.value as "sol" | "wsol" | "usdc" | "unwrap",
									)
								}
								className="block w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-foreground"
							>
								<option value="sol">SOL (owner → dest)</option>
								<option value="wsol">WSOL (fee ATA → dest)</option>
								<option value="usdc">USDC (fee ATA → dest)</option>
								<option value="unwrap">Unwrap WSOL → SOL (owner)</option>
							</select>
						</label>
						<label className="space-y-1 text-xs">
							<span className="text-muted-foreground">Amount</span>
							<input
								type="number"
								min={0}
								step="any"
								value={amount}
								onChange={(e) => setAmount(e.target.value)}
								className="block w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 num text-sm text-foreground"
							/>
						</label>
						<div className="sm:col-span-2">
							<button
								type="submit"
								className="btn-brand text-xs"
								disabled={pending}
							>
								{pending ? "Signing…" : "Sign & send"}
							</button>
						</div>
					</form>
					{txSig ? (
						<a
							href={solscanTx(txSig)}
							target="_blank"
							rel="noreferrer"
							className="text-xs text-brand hover:underline"
						>
							View on Solscan
						</a>
					) : null}
				</section>
			) : (
				<section className="panel p-5 md:p-6">
					<p className="text-xs text-muted-foreground">
						Withdraw is super-admin only. Admins can view balances and edit
						the fee BPS.
					</p>
				</section>
			)}

			{/* Transactions — bottom, filterable */}
			<section className="panel space-y-4 p-5 md:p-6">
				<div>
					<h2 className="text-sm font-semibold text-foreground">
						Transactions
					</h2>
					<p className="mt-1 text-xs text-muted-foreground">
						Fee inflows link to the Desk trader (handle + wallet) via the
						trade ledger. Click a row for Solscan. Person search uses
						handle, email, or wallet — ready for public profiles later.
					</p>
				</div>

				<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
					<label className="space-y-1 text-[10px] text-muted-foreground">
						From date
						<input
							type="date"
							value={txFrom}
							onChange={(e) => setTxFrom(e.target.value)}
							className="block w-full rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-foreground"
						/>
					</label>
					<label className="space-y-1 text-[10px] text-muted-foreground">
						To date
						<input
							type="date"
							value={txTo}
							onChange={(e) => setTxTo(e.target.value)}
							className="block w-full rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-foreground"
						/>
					</label>
					<label className="space-y-1 text-[10px] text-muted-foreground">
						Person
						<input
							value={txPerson}
							onChange={(e) => setTxPerson(e.target.value)}
							placeholder="handle, email, wallet…"
							className="block w-full rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-foreground"
						/>
					</label>
					<label className="space-y-1 text-[10px] text-muted-foreground">
						Address / sig
						<input
							value={txAddress}
							onChange={(e) => setTxAddress(e.target.value)}
							placeholder="pubkey, sig, SOL…"
							className="block w-full rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 num text-xs text-foreground"
						/>
					</label>
					<label className="space-y-1 text-[10px] text-muted-foreground">
						Account
						<select
							value={txSource}
							onChange={(e) => setTxSource(e.target.value)}
							className="block w-full rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-foreground"
						>
							<option value="all">All</option>
							<option value="owner">Owner</option>
							<option value="wsol">WSOL ATA</option>
							<option value="usdc">USDC ATA</option>
						</select>
					</label>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						className="btn-glass text-[10px]"
						onClick={() => {
							setTxFrom("");
							setTxTo("");
							setTxAddress("");
							setTxSource("all");
							setTxPerson("");
						}}
					>
						Clear filters
					</button>
					<span className="text-[10px] text-muted-foreground">
						{filteredTxs.length} of {overview?.signatures.length ?? 0}
					</span>
				</div>

				{filteredTxs.length ? (
					<ul className="divide-y divide-white/5">
						{filteredTxs.map((row) => (
							<li key={row.signature}>
								<a
									href={solscanTx(row.signature)}
									target="_blank"
									rel="noreferrer"
									className="flex flex-wrap items-start justify-between gap-2 py-2.5 transition-colors hover:bg-white/[0.03]"
								>
									<div className="min-w-0 flex flex-1 items-start gap-2.5">
										{row.trader ? (
											<span
												className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/15 text-[11px] font-bold text-brand"
												title={row.trader.email}
											>
												{(row.trader.handle ?? row.trader.email)
													.slice(0, 1)
													.toUpperCase()}
											</span>
										) : (
											<span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/5 text-[9px] text-muted-foreground">
												—
											</span>
										)}
										<div className="min-w-0 space-y-0.5">
											{row.trader ? (
												<p className="text-xs text-foreground">
													<span className="font-semibold">
														{row.trader.handle
															? `@${row.trader.handle}`
															: row.trader.email}
													</span>
													<span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
														{row.trader.side} ${row.trader.symbol}
														{" · "}
														{shortAddr(row.trader.wallet)}
													</span>
												</p>
											) : (
												<p className="text-[10px] text-muted-foreground">
													No Desk trader linked
													{row.source === "owner"
														? " · owner / funding"
														: " · pre-ledger or external"}
												</p>
											)}
											<p className="num text-xs font-semibold text-foreground hover:text-brand">
												{shortAddr(row.signature)}
												<span className="ml-2 font-normal text-muted-foreground">
													{row.source}
													{row.err ? " · failed" : ""}
												</span>
											</p>
											<p
												className={cn(
													"num text-sm font-semibold",
													row.summary?.includes("+") &&
														!row.summary.includes("−")
														? "text-emerald-400"
														: row.summary?.includes("−") &&
																!row.summary.includes("+")
															? "text-rose-300"
															: "text-foreground",
												)}
											>
												{row.summary ?? "Amount n/a"}
											</p>
											{row.accounts.length ? (
												<p className="num text-[10px] text-muted-foreground truncate">
													{row.accounts.map(shortAddr).join(" · ")}
												</p>
											) : null}
										</div>
									</div>
									<div className="shrink-0 text-right text-[10px] text-muted-foreground">
										{row.blockTime
											? new Date(row.blockTime * 1000).toLocaleString()
											: "—"}
										<p className="mt-1 text-brand">Solscan →</p>
									</div>
								</a>
							</li>
						))}
					</ul>
				) : (
					<p className="text-sm text-muted-foreground">
						{overview?.signatures.length
							? "No transactions match these filters"
							: "No recent signatures"}
					</p>
				)}
			</section>

			{hint ? (
				<p className="text-xs text-emerald-300/90">{hint}</p>
			) : null}
			{error ? (
				<p className={cn("text-xs text-rose-300")}>{error}</p>
			) : null}
		</div>
	);
}
