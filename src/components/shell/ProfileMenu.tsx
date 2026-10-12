import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { User } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { BetaTesterBadge } from "#/components/brand/Hastur";
import type { AdminSession } from "#/data/adminTypes";
import type { NoticePrefs } from "#/lib/notices";
import { isAcceptableHandle } from "#/lib/profileName";
import { logoutAdminFn } from "#/server/auth";
import {
	deletePushSubscriptionFn,
	listNoticesFn,
	saveNoticePrefsFn,
	savePushSubscriptionFn,
} from "#/server/notices";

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

function useDesktop() {
	const [desktop, setDesktop] = useState(false);
	useEffect(() => {
		const media = window.matchMedia("(min-width: 768px)");
		const apply = () => setDesktop(media.matches);
		apply();
		media.addEventListener("change", apply);
		return () => media.removeEventListener("change", apply);
	}, []);
	return desktop;
}

function keyBytes(value: string): Uint8Array {
	const pad = value.length % 4 === 0 ? "" : "=".repeat(4 - (value.length % 4));
	const b64 = value.replace(/-/g, "+").replace(/_/g, "/") + pad;
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

export function ProfileMenu({
	session,
	onSession,
}: {
	session: AdminSession;
	onSession: (next: AdminSession | null) => void;
}) {
	const desktop = useDesktop();
	const [open, setOpen] = useState(false);
	const [prefs, setPrefs] = useState<NoticePrefs>(DEFAULT_PREFS);
	const [push, setPush] = useState(false);
	const [vapid, setVapid] = useState<string | null>(null);
	const [hint, setHint] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [pending, start] = useTransition();
	const root = useRef<HTMLDivElement>(null);
	const loadNotices = useServerFn(listNoticesFn);
	const savePrefs = useServerFn(saveNoticePrefsFn);
	const saveSub = useServerFn(savePushSubscriptionFn);
	const dropSub = useServerFn(deletePushSubscriptionFn);
	const logout = useServerFn(logoutAdminFn);
	const navigate = useNavigate();
	const handle = isAcceptableHandle(session.name, session.email)
		? session.name
		: null;

	useEffect(() => {
		if (!open) return;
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
	}, [open, loadNotices]);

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
		if (!desktop) return;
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
			if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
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
				<div className="absolute right-0 z-50 mt-2 max-h-[min(32rem,calc(100vh-5rem))] w-80 overflow-y-auto rounded-2xl border border-white/10 bg-[#12131a] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.45)]">
					<p className="flex flex-wrap items-center gap-2">
						<span className="truncate text-sm font-semibold">
							{handle ?? "No handle yet"}
						</span>
						{session.role === "member" ? <BetaTesterBadge /> : null}
					</p>
					<p className="mt-0.5 truncate text-xs text-muted-foreground">
						{session.email}
					</p>
					{session.role === "member" ? (
						<p className="mt-3 text-[11px] text-muted-foreground">
							{handle
								? "Your handle can only be changed by an admin."
								: "Choose your handle on the sign-in screen. It can only be saved once."}
						</p>
					) : null}
					<div className="mt-4 border-t border-white/10 pt-3">
						<p className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
							Notifications
						</p>
						{desktop ? (
							push ? (
								<button
									type="button"
									className="mt-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
									disabled={busy}
									onClick={turnOff}
								>
									Browser alerts are on
								</button>
							) : (
								<button
									type="button"
									className="btn-amber mt-2 text-[11px] tracking-wide"
									disabled={busy}
									onClick={turnOn}
								>
									{busy ? "Turning on…" : "Turn on browser alerts"}
								</button>
							)
						) : null}
						{hint ? (
							<p className="mt-2 text-[11px] text-rose-200">{hint}</p>
						) : null}
						<ul className="mt-3 space-y-2">
							{NOTICE_CHOICES.map(([key, label, detail]) => (
								<li key={key}>
									<label className="flex items-start gap-2 text-[12px] text-foreground">
										<input
											type="checkbox"
											className="mt-0.5 accent-brand"
											checked={prefs[key]}
											onChange={() => togglePref(key)}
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
						<label className="mt-3 flex items-start gap-2 border-t border-white/10 pt-3 text-[12px] text-foreground">
							<input
								type="checkbox"
								className="mt-0.5 accent-brand"
								checked={prefs.mail}
								onChange={() => togglePref("mail")}
							/>
							<span>
								Email
								<span className="mt-0.5 block text-[11px] text-muted-foreground">
									Crucial messages and announcements from hastur.
								</span>
							</span>
						</label>
					</div>
					<button
						type="button"
						className="btn-glass mt-4 w-full text-xs"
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
			) : null}
		</div>
	);
}
