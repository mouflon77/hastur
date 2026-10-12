import { useServerFn } from "@tanstack/react-start";
import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "#/lib/cn";
import type { InboxNotice } from "#/lib/notices";
import {
	listNoticesFn,
	markAllNoticesReadFn,
	markNoticeReadFn,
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

function noticeKey(title: string, body: string): string {
	return `${title}\n${body}`;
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
	const [toasts, setToasts] = useState<InboxNotice[]>([]);
	const root = useRef<HTMLDivElement>(null);
	const load = useServerFn(listNoticesFn);
	const markOne = useServerFn(markNoticeReadFn);
	const markAll = useServerFn(markAllNoticesReadFn);
	const saveSub = useServerFn(savePushSubscriptionFn);
	const loadRef = useRef(load);
	const saveSubRef = useRef(saveSub);
	loadRef.current = load;
	saveSubRef.current = saveSub;
	const seen = useRef(new Set<string>());
	const primed = useRef(false);
	const swShown = useRef(new Set<string>());
	const announced = useRef(new Set<string>());

	async function refresh() {
		const next = await loadRef.current();
		const fresh = next.notices.filter(
			(notice) => !notice.read && !seen.current.has(notice.id),
		);
		for (const notice of next.notices) seen.current.add(notice.id);
		const ready = primed.current;
		primed.current = true;
		if (ready) {
			const arrivals = fresh.filter(
				(notice) => !announced.current.has(notice.id),
			);
			for (const notice of arrivals) announced.current.add(notice.id);
			if (arrivals.length && document.visibilityState === "visible") {
				setToasts(arrivals.slice(0, 3));
			}
			const pagePopups = arrivals.filter(
				(notice) =>
					!swShown.current.has(noticeKey(notice.title, notice.body)),
			);
			if (
				typeof Notification !== "undefined" &&
				Notification.permission === "granted"
			) {
				for (const notice of pagePopups) {
					try {
						const popup = new Notification(notice.title, {
							body: notice.body,
							tag: notice.href || notice.id,
						});
						popup.onclick = () => {
							window.focus();
							if (notice.href) window.location.assign(notice.href);
						};
					} catch {
						/* the browser can withdraw permission between checks */
					}
				}
			}
		}
		setNotices(next.notices);
		setUnread(next.unread);
		return next;
	}

	useEffect(() => {
		if (!toasts.length) return;
		const timer = window.setTimeout(() => setToasts([]), 8000);
		return () => window.clearTimeout(timer);
	}, [toasts]);

	useEffect(() => {
		if (!desktop) return;
		const tick = () => {
			refresh().catch(() => undefined);
		};
		tick();
		const timer = window.setInterval(() => {
			if (document.visibilityState === "visible") tick();
		}, 20000);
		const onVisible = () => {
			if (document.visibilityState === "visible") tick();
		};
		document.addEventListener("visibilitychange", onVisible);

		if ("serviceWorker" in navigator) {
			navigator.serviceWorker.register("/sw.js").catch(() => undefined);
			const onMessage = (event: MessageEvent) => {
				const data = event.data as
					| {
							type?: string;
							title?: string;
							body?: string;
							shown?: boolean;
					  }
					| undefined;
				if (data?.type !== "hastur-notice") return;
				if (data.shown && data.title) {
					swShown.current.add(noticeKey(data.title, data.body ?? ""));
				}
				tick();
			};
			navigator.serviceWorker.addEventListener("message", onMessage);
			return () => {
				window.clearInterval(timer);
				document.removeEventListener("visibilitychange", onVisible);
				navigator.serviceWorker.removeEventListener("message", onMessage);
			};
		}

		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", onVisible);
		};
	}, [desktop]);

	useEffect(() => {
		if (!desktop) return;
		if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
		if (typeof Notification === "undefined") return;
		let stopped = false;
		refresh()
			.then(async (next) => {
				if (stopped || Notification.permission !== "granted") return;
				const registration = await navigator.serviceWorker.register("/sw.js");
				let subscription = await registration.pushManager.getSubscription();
				if (!subscription && next.push && next.vapidPublicKey) {
					subscription = await registration.pushManager.subscribe({
						userVisibleOnly: true,
						applicationServerKey: keyBytes(
							next.vapidPublicKey,
						) as BufferSource,
					});
				}
				const json = subscription?.toJSON();
				if (!json?.endpoint || !json.keys?.p256dh || !json.keys.auth) return;
				await saveSubRef.current({
					data: {
						endpoint: json.endpoint,
						p256dh: json.keys.p256dh,
						auth: json.keys.auth,
					},
				});
			})
			.catch(() => undefined);
		return () => {
			stopped = true;
		};
	}, [desktop]);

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

	if (!desktop) return null;

	return (
		<div className="relative" ref={root}>
			{toasts.length ? (
				<div className="fixed top-16 right-4 z-[60] flex w-80 flex-col gap-2">
					{toasts.map((notice) => (
						<a
							key={notice.id}
							href={notice.href || "/pulse"}
							className="rounded-2xl border border-white/10 bg-[#12131a] px-3 py-3 shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
							onClick={() => {
								setToasts((rows) =>
									rows.filter((row) => row.id !== notice.id),
								);
								if (!notice.read) {
									markOne({ data: { id: notice.id } }).catch(() => undefined);
								}
							}}
						>
							<span className="block text-xs font-semibold">
								{notice.title}
							</span>
							<span className="mt-0.5 block text-[11px] text-muted-foreground">
								{notice.body}
							</span>
						</a>
					))}
				</div>
			) : null}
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
						Alert choices are on your profile. A story notice opens that story.
					</p>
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
