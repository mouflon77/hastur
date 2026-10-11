import { useServerFn } from "@tanstack/react-start";
import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "#/lib/cn";
import type { InboxNotice, NoticePrefs } from "#/lib/notices";
import {
	deletePushSubscriptionFn,
	listNoticesFn,
	markAllNoticesReadFn,
	markNoticeReadFn,
	saveNoticePrefsFn,
	savePushSubscriptionFn,
} from "#/server/notices";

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

function age(iso: string): string {
	const then = Date.parse(iso);
	if (!Number.isFinite(then)) return "";
	const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${hours}h`;
	return `${Math.round(hours / 24)}d`;
}

export function NotificationBell() {
	const desktop = useDesktop();
	const [open, setOpen] = useState(false);
	const [notices, setNotices] = useState<InboxNotice[]>([]);
	const [unread, setUnread] = useState(0);
	const [prefs, setPrefs] = useState<NoticePrefs>({
		watches: true,
		launches: true,
		messages: true,
	});
	const [push, setPush] = useState(false);
	const [vapid, setVapid] = useState<string | null>(null);
	const [hint, setHint] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const load = useServerFn(listNoticesFn);
	const markOne = useServerFn(markNoticeReadFn);
	const markAll = useServerFn(markAllNoticesReadFn);
	const savePrefs = useServerFn(saveNoticePrefsFn);
	const saveSub = useServerFn(savePushSubscriptionFn);
	const dropSub = useServerFn(deletePushSubscriptionFn);

	async function refresh() {
		const next = await load();
		setNotices(next.notices);
		setUnread(next.unread);
		setPrefs(next.prefs);
		setPush(next.push);
		setVapid(next.vapidPublicKey);
	}

	useEffect(() => {
		if (!desktop) return;
		let cancelled = false;
		load()
			.then((next) => {
				if (cancelled) return;
				setNotices(next.notices);
				setUnread(next.unread);
				setPrefs(next.prefs);
				setPush(next.push);
				setVapid(next.vapidPublicKey);
			})
			.catch(() => {
				/* inbox stays empty until the next open */
			});
		return () => {
			cancelled = true;
		};
	}, [desktop, load]);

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

	async function turnOn() {
		setHint(null);
		if (!desktop) return;
		if (!vapid) {
			setHint(
				"Browser push is not configured on this server yet. The inbox still works.",
			);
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

	async function togglePref(key: keyof NoticePrefs) {
		const next = { ...prefs, [key]: !prefs[key] };
		setPrefs(next);
		try {
			await savePrefs({ data: next });
		} catch {
			setPrefs(prefs);
		}
	}

	if (!desktop) return null;

	return (
		<div className="relative" ref={root}>
			<button
				type="button"
				className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-foreground"
				aria-label={
					unread ? `Notifications, ${unread} unread` : "Notifications"
				}
				aria-expanded={open}
				onClick={() => {
					setOpen((value) => !value);
					refresh().catch(() => undefined);
				}}
			>
				<Bell className="h-4 w-4" />
				{unread > 0 ? (
					<span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold text-black">
						{unread > 9 ? "9+" : unread}
					</span>
				) : null}
			</button>
			{open ? (
				<div className="absolute right-0 z-50 mt-2 w-80 rounded-2xl border border-white/10 bg-[#12131a] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.45)]">
					<div className="flex items-center justify-between gap-2">
						<p className="text-sm font-semibold">Notifications</p>
						{unread > 0 ? (
							<button
								type="button"
								className="text-[11px] font-semibold text-brand"
								onClick={() => {
									setNotices((rows) =>
										rows.map((row) => ({ ...row, read: true })),
									);
									setUnread(0);
									markAll().catch(() => refresh());
								}}
							>
								Mark read
							</button>
						) : null}
					</div>
					<p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
						Watched stories, new launches, and messages from hastur. Browser
						alerts stay off until you turn them on.
					</p>
					{push ? (
						<button
							type="button"
							className="mt-3 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
							disabled={busy}
							onClick={turnOff}
						>
							Browser alerts are on
						</button>
					) : (
						<button
							type="button"
							className="btn-amber mt-3 text-[11px] tracking-wide"
							disabled={busy}
							onClick={turnOn}
						>
							{busy ? "Turning on…" : "Turn on"}
						</button>
					)}
					{hint ? (
						<p className="mt-2 text-[11px] text-rose-200">{hint}</p>
					) : null}
					<div className="mt-3 flex flex-wrap gap-1.5">
						{(
							[
								["watches", "Stories"],
								["launches", "Launches"],
								["messages", "Messages"],
							] as const
						).map(([key, label]) => (
							<button
								key={key}
								type="button"
								aria-pressed={prefs[key]}
								onClick={() => togglePref(key)}
								className={cn(
									"rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-wide",
									prefs[key]
										? "border-brand/40 bg-brand/15 text-brand"
										: "border-white/10 text-muted-foreground",
								)}
							>
								{label}
							</button>
						))}
					</div>
					<ul className="mt-3 max-h-72 space-y-1 overflow-y-auto">
						{notices.length === 0 ? (
							<li className="py-3 text-xs text-muted-foreground">
								Nothing new.
							</li>
						) : (
							notices.map((notice) => (
								<li key={notice.id}>
									<a
										href={notice.href || "/pulse"}
										className={cn(
											"block rounded-xl px-2 py-2 hover:bg-white/5",
											notice.read ? "opacity-60" : "",
										)}
										onClick={() => {
											setOpen(false);
											if (!notice.read) {
												setUnread((count) => Math.max(0, count - 1));
												markOne({ data: { id: notice.id } }).catch(
													() => undefined,
												);
											}
										}}
									>
										<span className="flex items-baseline justify-between gap-2">
											<span className="text-xs font-semibold">
												{notice.title}
											</span>
											<span className="shrink-0 text-[10px] text-muted-foreground">
												{age(notice.created_at)}
											</span>
										</span>
										<span className="mt-0.5 block text-[11px] text-muted-foreground">
											{notice.body}
										</span>
									</a>
								</li>
							))
						)}
					</ul>
				</div>
			) : null}
		</div>
	);
}
