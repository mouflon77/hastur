import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useWallet } from "@solana/wallet-adapter-react";
import { User } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { BetaTesterBadge } from "#/components/brand/Hastur";
import {
	CreateWalletLink,
	WalletConnectButton,
} from "#/components/wallet/WalletConnectButton";
import type { AdminSession } from "#/data/adminTypes";
import { moneyUsd } from "#/lib/outbreakDesk";
import { isAcceptableHandle } from "#/lib/profileName";
import { logoutAdminFn } from "#/server/auth";
import { listDeskHoldingsFn } from "#/server/swap";

type PreviewHolding = {
	symbol: string;
	uiAmount: number;
	valueUsd: number | null;
};

export function ProfileMenu({
	session,
	onSession,
}: {
	session: AdminSession;
	onSession: (next: AdminSession | null) => void;
}) {
	const [open, setOpen] = useState(false);
	const [pending, start] = useTransition();
	const root = useRef<HTMLDivElement>(null);
	const logout = useServerFn(logoutAdminFn);
	const loadHoldings = useServerFn(listDeskHoldingsFn);
	const navigate = useNavigate();
	const { publicKey, connected } = useWallet();
	const [solUi, setSolUi] = useState<number | null>(null);
	const [preview, setPreview] = useState<PreviewHolding[]>([]);
	const [holdingsError, setHoldingsError] = useState<string | null>(null);
	const handle = isAcceptableHandle(session.name, session.email)
		? session.name
		: null;

	useEffect(() => {
		if (!open) return;
		function onPointer(event: MouseEvent) {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		}
		function onKey(event: KeyboardEvent) {
			if (event.key === "Escape") setOpen(false);
		}
		document.addEventListener("mousedown", onPointer);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onPointer);
			document.removeEventListener("keydown", onKey);
		};
	}, [open]);

	useEffect(() => {
		if (!open || !connected || !publicKey) {
			setPreview([]);
			setSolUi(null);
			setHoldingsError(null);
			return;
		}
		let cancelled = false;
		loadHoldings({ data: { owner: publicKey.toBase58() } })
			.then((res) => {
				if (cancelled) return;
				setSolUi(res.solUi);
				setHoldingsError(res.error);
				setPreview(
					res.holdings.slice(0, 3).map((h) => ({
						symbol: h.symbol,
						uiAmount: h.uiAmount,
						valueUsd: h.valueUsd,
					})),
				);
			})
			.catch(() => {
				if (!cancelled) setHoldingsError("Could not load funds");
			});
		return () => {
			cancelled = true;
		};
	}, [open, connected, publicKey, loadHoldings]);

	return (
		<div className="relative" ref={root}>
			<button
				type="button"
				className="flex h-9 w-9 items-center justify-center rounded-full border border-brand/40 bg-brand/20 text-sm font-bold text-brand"
				aria-label="Profile"
				aria-expanded={open}
				onClick={() => setOpen((value) => !value)}
			>
				<User className="h-4 w-4" />
			</button>
			{open ? (
				<div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-white/10 bg-[#12131a] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.45)]">
					<p className="flex flex-wrap items-center gap-2">
						<span className="truncate text-sm font-semibold">
							{handle ?? "No handle yet"}
						</span>
						{session.role === "member" ? <BetaTesterBadge /> : null}
					</p>
					<p className="mt-0.5 truncate text-xs text-muted-foreground">
						{session.email}
					</p>

					<div className="mt-3 border-t border-white/10 pt-3">
						<p className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
							Wallet funds
						</p>
						{!connected ? (
							<div className="mt-2 flex flex-wrap items-center gap-2">
								<WalletConnectButton compact />
								<CreateWalletLink />
							</div>
						) : (
							<div className="mt-2 space-y-1.5 text-[11px] text-muted-foreground">
								<p className="text-foreground">
									SOL{" "}
									<span className="num font-semibold">
										{solUi == null ? "…" : solUi.toFixed(4)}
									</span>
								</p>
								{preview.length ? (
									<ul className="space-y-1">
										{preview.map((h) => (
											<li
												key={h.symbol}
												className="flex justify-between gap-2"
											>
												<span className="truncate">${h.symbol}</span>
												<span className="num shrink-0">
													{h.uiAmount < 1
														? h.uiAmount.toPrecision(3)
														: h.uiAmount.toFixed(2)}
													{h.valueUsd != null
														? ` · ${moneyUsd(h.valueUsd)}`
														: ""}
												</span>
											</li>
										))}
									</ul>
								) : (
									<p>No Desk top-30 holdings</p>
								)}
								{holdingsError ? (
									<p className="text-rose-200/90">{holdingsError}</p>
								) : null}
								<button
									type="button"
									className="mt-1 text-[11px] font-semibold text-brand underline-offset-2 hover:underline"
									onClick={() => {
										setOpen(false);
										void navigate({
											to: "/account",
											search: { tab: "account" },
										});
									}}
								>
									More → Account
								</button>
							</div>
						)}
					</div>

					<div className="mt-3 flex flex-col gap-2 border-t border-white/10 pt-3">
						<Link
							to="/account"
							search={{ tab: "account" }}
							className="text-[12px] font-semibold text-foreground hover:text-brand"
							onClick={() => setOpen(false)}
						>
							Account settings
						</Link>
						<button
							type="button"
							className="btn-glass w-full text-xs"
							disabled={pending}
							onClick={() =>
								start(async () => {
									await logout();
									onSession(null);
									setOpen(false);
									void navigate({ to: "/pulse" });
								})
							}
						>
							Sign out
						</button>
					</div>
				</div>
			) : null}
		</div>
	);
}
