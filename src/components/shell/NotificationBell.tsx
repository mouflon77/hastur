import { useServerFn } from "@tanstack/react-start";
import { Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "#/lib/cn";
import type { InboxNotice } from "#/lib/notices";
import {
	listNoticesFn,
	markAllNoticesReadFn,
	markNoticeReadFn,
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
	const root = useRef<HTMLDivElement>(null);
	const load = useServerFn(listNoticesFn);
	const markOne = useServerFn(markNoticeReadFn);
	const markAll = useServerFn(markAllNoticesReadFn);

	async function refresh() {
		const next = await load();
		setNotices(next.notices);
		setUnread(next.unread);
	}

	useEffect(() => {
		if (!desktop) return;
		let cancelled = false;
		load()
			.then((next) => {
				if (cancelled) return;
				setNotices(next.notices);
				setUnread(next.unread);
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
