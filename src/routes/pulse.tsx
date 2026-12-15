import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
	Activity,
	ChevronLeft,
	ChevronRight,
	Columns3,
	Eye,
	Search,
	Flame,
	Trophy,
	X,
} from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { z } from "zod";
import { FeedCard } from "#/components/feed/FeedCard";
import { SourceMark } from "#/components/feed/SourceMark";
import { AdminCoinRail } from "#/components/pulse/AdminCoinRail";
import { CoinCard } from "#/components/pulse/CoinCard";
import {
	NarrativeBoard,
	type NarrativeLane,
	narrativeLane,
} from "#/components/pulse/NarrativeBoard";
import { NarrativeDetail } from "#/components/pulse/NarrativeDetail";
import { PulseLeaderboard } from "#/components/pulse/PulseLeaderboard";
import { PulseOutbreakDesk } from "#/components/pulse/PulseOutbreakDesk";
import { AppShell } from "#/components/shell/AppShell";
import type { OutbreakDeskResponse } from "#/lib/outbreakDesk";
import { COOKIE_CHOICE_EVENT } from "#/components/shell/CookieNotice";
import {
	cardAthFdv,
	cardPeakR0,
	type LeaderboardMetric,
	type LeaderboardWindow,
} from "#/lib/leaderboard";
import { isDemoLaunch } from "#/modules/index/demoLaunch";
import type {
	PulsePage,
	PulseSearchResult,
	PulseSourceCounts,
	PulseSourceFilter,
	PulseView,
	PulseViewCounts,
} from "#/data/queries/pulse";
import type { CoinRow, NarrativeCard } from "#/data/types";
import { cn } from "#/lib/cn";
import { needsProfileHandle } from "#/lib/profileName";
import { redirectUnlessTerms } from "#/lib/terms";
import type { StoryLane } from "#/lib/tokenAnalytics";
import {
	type CookieChoice,
	readCookieChoice,
	readWatchIds,
	writeWatchIds,
} from "#/lib/watchlist";
import { sortWatchedNarratives } from "#/lib/watchSort";
import { getAdminSessionFn } from "#/server/auth";
import {
	importWatchesFn,
	listWatchesFn,
	toggleWatchFn,
} from "#/server/notices";
import {
	attachNarrativeLaunchFn,
	getCoinsFn,
	getLeaderboardFn,
	getNarrativeCardFn,
	getOutbreakDeskFn,
	getPulseFn,
	getWatchedFn,
	searchPulseFn,
} from "#/server/pulse";
import { refreshIndexFn } from "#/server/refresh";

type WatchRow = { id: string; lane_at_watch: StoryLane };

function applyWatchRows(rows: WatchRow[]): {
	ids: string[];
	lanes: Record<string, StoryLane>;
} {
	const lanes: Record<string, StoryLane> = {};
	for (const row of rows) lanes[row.id] = row.lane_at_watch;
	return { ids: rows.map((row) => row.id), lanes };
}

type SourceFilter = PulseSourceFilter;

const PAGE_SIZE = 50;
const BOARD_RELOAD_MS = 90_000;
const LAYOUT_KEY = "hastur-pulse-layout";

function mergeNarratives(...groups: NarrativeCard[][]): NarrativeCard[] {
	const byId = new Map<string, NarrativeCard>();
	for (const group of groups) {
		for (const narrative of group) byId.set(narrative.id, narrative);
	}
	return [...byId.values()];
}

const EMPTY_COUNTS: PulseSourceCounts = {
	all: 0,
	news: 0,
	reddit: 0,
	x: 0,
	youtube: 0,
};
const EMPTY_VIEWS: PulseViewCounts = {
	latest: 0,
	updated: 0,
	highest: 0,
	archived: 0,
};

const pulseSearchSchema = z.object({
	page: z.number().int().min(1).default(1).catch(1),
	source: z
		.enum(["all", "news", "reddit", "x", "youtube"])
		.default("all")
		.catch("all"),
	view: z
		.enum(["latest", "updated", "highest", "archived", "watching"])
		.default("latest")
		.catch("latest"),
	tab: z
		.enum(["live", "leaderboard", "outbreak"])
		.default("live")
		.catch("live"),
	lbMetric: z.enum(["ath", "r0"]).default("r0").catch("r0"),
	lbWindow: z.enum(["6h", "12h", "1d", "1w", "1m"]).default("1d").catch("1d"),
});

export const Route = createFileRoute("/pulse")({
	validateSearch: pulseSearchSchema,
	// Document request stays a shell. The board loads after paint so a
	// full refresh cannot trip Cloudflare Error 1102 while rendering HTML.
	ssr: false,
	loader: async () => {
		let session: Awaited<ReturnType<typeof getAdminSessionFn>> = null;
		try {
			session = await getAdminSessionFn();
		} catch {
			throw redirect({ to: "/" });
		}
		if (!session) throw redirect({ to: "/" });
		if (needsProfileHandle(session)) {
			throw redirect({ to: "/login" });
		}
		redirectUnlessTerms(session);
		if (!session.onboarded) {
			throw redirect({ to: "/onboarding" });
		}
		const role = session.role;
		return {
			role,
			isAdmin: role === "super" || role === "admin",
			signedIn: true as const,
		};
	},
	head: () => ({
		meta: [
			{ title: "Pulse · hastur" },
			{
				name: "description",
				content: "Live lore — Signal, Fringe, Velocity, and R₀.",
			},
		],
	}),
	component: PulsePageView,
});

function emptyBoard(view: PulseView): PulsePage {
	return {
		narratives: [],
		total: 0,
		page: 1,
		pageSize: PAGE_SIZE,
		counts: EMPTY_COUNTS,
		viewCounts: EMPTY_VIEWS,
		view,
	};
}

function PulsePageView() {
	const data = Route.useLoaderData();
	const { page, source, view, tab, lbMetric, lbWindow } = Route.useSearch();
	const navigate = useNavigate({ from: "/pulse" });
	const [board, setBoard] = useState<PulsePage>(() => emptyBoard(view));
	const [coins, setCoins] = useState<CoinRow[]>([]);
	const [isAdmin] = useState(data.isAdmin);
	const [signedIn] = useState(data.signedIn);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	/** Keeps the open story on screen after it leaves the Watching shelf. */
	const [opened, setOpened] = useState<NarrativeCard | null>(null);
	const [matchMsg, setMatchMsg] = useState<string | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [loadingBoard, setLoadingBoard] = useState(true);
	const [watchIds, setWatchIds] = useState<string[]>([]);
	const [watchLanes, setWatchLanes] = useState<Record<string, StoryLane>>({});
	const [watchesReady, setWatchesReady] = useState(false);
	const [cookieChoice, setCookieChoice] = useState<CookieChoice>("unknown");
	const refresh = useServerFn(refreshIndexFn);
	const reloadPulse = useServerFn(getPulseFn);
	const loadLeaderboard = useServerFn(getLeaderboardFn);
	const loadOutbreakDesk = useServerFn(getOutbreakDeskFn);
	const loadWatched = useServerFn(getWatchedFn);
	const reloadCoins = useServerFn(getCoinsFn);
	const runPulseSearch = useServerFn(searchPulseFn);
	const loadNarrativeCard = useServerFn(getNarrativeCardFn);
	const attachLaunch = useServerFn(attachNarrativeLaunchFn);
	const listWatches = useServerFn(listWatchesFn);
	const importWatches = useServerFn(importWatchesFn);
	const toggleWatchServer = useServerFn(toggleWatchFn);
	const [pending, start] = useTransition();
	const [searchInput, setSearchInput] = useState("");
	const [debouncedQuery, setDebouncedQuery] = useState("");
	const [searchTab, setSearchTab] = useState<"narratives" | "coins">(
		"narratives",
	);
	const [searchSort, setSearchSort] = useState<
		"relevance" | "recent" | "r0" | "ath"
	>("relevance");
	const [searchTokenFilter, setSearchTokenFilter] = useState<
		"all" | "with_token" | "no_token"
	>("all");
	const [searchStageFilter, setSearchStageFilter] = useState<
		"all" | "early" | "forming" | "outbreak"
	>("all");
	const [searchSourceFilter, setSearchSourceFilter] =
		useState<SourceFilter>("all");
	const [searchCoinSort, setSearchCoinSort] = useState<
		"relevance" | "recent" | "ath" | "fdv"
	>("relevance");
	const [searchCoinFilter, setSearchCoinFilter] = useState<
		"all" | "live" | "dust" | "with_lore"
	>("all");
	const [searchResult, setSearchResult] = useState<PulseSearchResult | null>(
		null,
	);
	const [searching, setSearching] = useState(false);
	const [layout, setLayout] = useState<"feed" | "board">(() => {
		if (typeof localStorage === "undefined") return "board";
		const saved = localStorage.getItem(LAYOUT_KEY);
		if (saved === "feed" || saved === "board") return saved;
		return "board";
	});
	const [laneNarratives, setLaneNarratives] = useState<NarrativeCard[]>([]);
	const [lanesLoading, setLanesLoading] = useState(false);
	const [leaderboardNarratives, setLeaderboardNarratives] = useState<
		NarrativeCard[]
	>([]);
	const [leaderboardUpdatedAt, setLeaderboardUpdatedAt] = useState<
		string | null
	>(null);
	const [leaderboardLoading, setLeaderboardLoading] = useState(false);
	const [outbreakDesk, setOutbreakDesk] = useState<OutbreakDeskResponse | null>(
		null,
	);
	const [outbreakDeskLoading, setOutbreakDeskLoading] = useState(false);

	async function reloadAll(opts?: {
		page?: number;
		source?: SourceFilter;
		view?: PulseView;
	}) {
		const nextView = opts?.view ?? view;
		if (nextView === "watching") {
			const loaded = watchIds.length
				? await loadWatched({ data: { ids: watchIds } })
				: [];
			const narratives = sortWatchedNarratives(loaded, watchLanes);
			setBoard((prev) => ({
				...prev,
				narratives,
				total: narratives.length,
				page: 1,
				pageSize: PAGE_SIZE,
				view: "watching",
			}));
			setLoadError(null);
			return;
		}
		const next = await reloadPulse({
			data: {
				page: opts?.page ?? page,
				pageSize: PAGE_SIZE,
				source: opts?.source ?? source,
				view: nextView,
			},
		});
		setBoard(next);
		setLoadError(null);
		if (signedIn) {
			try {
				setCoins(await reloadCoins());
			} catch {
				/* coins are optional; the board still stands */
			}
		}
		return next;
	}

	async function reloadLanes(nextSource?: SourceFilter) {
		const src = nextSource ?? source;
		if (view === "watching") return;
		const [latest, updated] = await Promise.all([
			reloadPulse({
				data: { page: 1, pageSize: PAGE_SIZE, source: src, view: "latest" },
			}),
			reloadPulse({
				data: { page: 1, pageSize: PAGE_SIZE, source: src, view: "updated" },
			}),
		]);
		setLaneNarratives(mergeNarratives(latest.narratives, updated.narratives));
	}

	async function reloadLeaderboard(opts?: {
		metric?: LeaderboardMetric;
		window?: LeaderboardWindow;
		forceRefresh?: boolean;
	}) {
		const res = await loadLeaderboard({
			data: {
				metric: opts?.metric ?? lbMetric,
				window: opts?.window ?? lbWindow,
				forceRefresh: opts?.forceRefresh,
			},
		});
		setLeaderboardNarratives(res.narratives);
		setLeaderboardUpdatedAt(res.updatedAt);
		setLoadError(null);
		return res;
	}

	async function reloadOutbreakDesk(opts?: { forceRefresh?: boolean }) {
		const res = await loadOutbreakDesk({
			data: { forceRefresh: opts?.forceRefresh },
		});
		setOutbreakDesk(res);
		setLoadError(null);
		return res;
	}

	const narratives = board.narratives;
	const counts: PulseSourceCounts = board.counts;
	const viewCounts: PulseViewCounts = board.viewCounts;
	const totalPages = Math.max(1, Math.ceil(board.total / board.pageSize));
	const canPrev = page > 1;
	const canNext = page < totalPages;

	const selected =
		narratives.find((n) => n.id === selectedId) ??
		laneNarratives.find((n) => n.id === selectedId) ??
		leaderboardNarratives.find((n) => n.id === selectedId) ??
		outbreakDesk?.rows.find((r) => r.narrative.id === selectedId)?.narrative ??
		searchResult?.narratives.find((n) => n.id === selectedId) ??
		(opened?.id === selectedId ? opened : null);

	const filteredSearchNarratives = (() => {
		if (!searchResult) return [];
		const filtered = searchResult.narratives.filter((n) => {
			const realCoins = n.launches.filter((l) => !isDemoLaunch(l));
			if (searchTokenFilter === "with_token" && realCoins.length === 0) {
				return false;
			}
			if (searchTokenFilter === "no_token" && realCoins.length > 0) {
				return false;
			}
			if (searchStageFilter !== "all" && narrativeLane(n) !== searchStageFilter) {
				return false;
			}
			if (
				searchSourceFilter !== "all" &&
				!n.source_meta.some((m) => m.source === searchSourceFilter)
			) {
				return false;
			}
			return true;
		});
		if (searchSort === "recent") {
			return [...filtered].sort((a, b) =>
				b.updated_at.localeCompare(a.updated_at),
			);
		}
		if (searchSort === "r0") {
			return [...filtered].sort(
				(a, b) =>
					(b.r0 ?? cardPeakR0(b)) - (a.r0 ?? cardPeakR0(a)) ||
					cardPeakR0(b) - cardPeakR0(a) ||
					b.updated_at.localeCompare(a.updated_at),
			);
		}
		if (searchSort === "ath") {
			return [...filtered].sort(
				(a, b) =>
					cardAthFdv(b) - cardAthFdv(a) ||
					(b.r0 ?? 0) - (a.r0 ?? 0) ||
					b.updated_at.localeCompare(a.updated_at),
			);
		}
		return filtered;
	})();

	const filteredSearchCoins = (() => {
		if (!searchResult) return [];
		const filtered = searchResult.coins.filter((c) => {
			if (searchCoinFilter === "live" && c.lifecycle_stage === "dust") {
				return false;
			}
			if (searchCoinFilter === "dust" && c.lifecycle_stage !== "dust") {
				return false;
			}
			if (searchCoinFilter === "with_lore" && c.narratives.length === 0) {
				return false;
			}
			return true;
		});
		if (searchCoinSort === "recent") {
			return [...filtered].sort((a, b) =>
				b.launched_at.localeCompare(a.launched_at),
			);
		}
		if (searchCoinSort === "ath") {
			return [...filtered].sort(
				(a, b) =>
					(b.ath_fdv_usd ?? b.final_fdv_usd ?? 0) -
						(a.ath_fdv_usd ?? a.final_fdv_usd ?? 0) ||
					b.launched_at.localeCompare(a.launched_at),
			);
		}
		if (searchCoinSort === "fdv") {
			return [...filtered].sort(
				(a, b) =>
					(b.final_fdv_usd ?? b.final_mcap_usd ?? 0) -
						(a.final_fdv_usd ?? a.final_mcap_usd ?? 0) ||
					b.launched_at.localeCompare(a.launched_at),
			);
		}
		return filtered;
	})();

	const hasActiveNarrativeSearchFilters =
		searchSort !== "relevance" ||
		searchTokenFilter !== "all" ||
		searchStageFilter !== "all" ||
		searchSourceFilter !== "all";

	const hasActiveCoinSearchFilters =
		searchCoinSort !== "relevance" || searchCoinFilter !== "all";

	useEffect(() => {
		const trimmed = searchInput.trim();
		if (trimmed.length < 2) {
			setDebouncedQuery("");
			setSearchResult(null);
			setSearching(false);
			return;
		}
		const timer = window.setTimeout(() => {
			setDebouncedQuery(trimmed);
		}, 280);
		return () => window.clearTimeout(timer);
	}, [searchInput]);

	useEffect(() => {
		if (!debouncedQuery) return;
		let cancelled = false;
		setSearching(true);
		runPulseSearch({ data: { query: debouncedQuery } })
			.then((res) => {
				if (cancelled) return;
				setSearchResult(res);
				// Auto-switch to Coins tab when query only matched coins (e.g. a CA or ticker with no direct narrative hit)
				if (res.narratives.length === 0 && res.coins.length > 0) {
					setSearchTab("coins");
				} else if (res.narratives.length > 0 && res.coins.length === 0) {
					setSearchTab("narratives");
				}
			})
			.catch((e) => {
				if (cancelled) return;
				console.error("[pulse] search failed", e);
			})
			.finally(() => {
				if (!cancelled) setSearching(false);
			});
		return () => {
			cancelled = true;
		};
	}, [debouncedQuery, runPulseSearch]);

	async function openNarrativeById(narrativeId: string) {
		const existing =
			searchResult?.narratives.find((n) => n.id === narrativeId) ??
			narratives.find((n) => n.id === narrativeId) ??
			laneNarratives.find((n) => n.id === narrativeId) ??
			leaderboardNarratives.find((n) => n.id === narrativeId) ??
			outbreakDesk?.rows.find((r) => r.narrative.id === narrativeId)?.narrative;
		if (existing) {
			setSelectedId(existing.id);
			setOpened(existing);
			return;
		}
		try {
			const loaded = await loadNarrativeCard({ data: { narrativeId } });
			if (loaded) {
				setSelectedId(loaded.id);
				setOpened(loaded);
			}
		} catch (e) {
			console.error("[pulse] failed to load narrative card", e);
		}
	}

	useEffect(() => {
		if (view === "watching" && !watchesReady) return;
		let cancelled = false;
		setLoadingBoard(true);
		setLoadError(null);
		reloadAll()
			.catch((e) => {
				if (cancelled) return;
				console.error("[pulse] board load failed", e);
				setLoadError(
					"Pulse is busy on Cloudflare. Wait a moment and try again.",
				);
			})
			.finally(() => {
				if (!cancelled) setLoadingBoard(false);
			});
		return () => {
			cancelled = true;
		};
		// reloadAll closes over the current search params and watch list.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		page,
		source,
		view,
		view === "watching" ? watchIds.join(",") : "",
		view === "watching" ? JSON.stringify(watchLanes) : "",
		watchesReady,
	]);

	useEffect(() => {
		const choice = readCookieChoice();
		setCookieChoice(choice);
		const onChoice = () => {
			const next = readCookieChoice();
			setCookieChoice(next);
			if (next === "yes") {
				setWatchIds((ids) => {
					writeWatchIds(ids);
					return ids;
				});
			}
		};
		window.addEventListener(COOKIE_CHOICE_EVENT, onChoice);
		return () => window.removeEventListener(COOKIE_CHOICE_EVENT, onChoice);
	}, []);

	useEffect(() => {
		if (!signedIn) {
			const choice = readCookieChoice();
			if (choice === "yes") setWatchIds(readWatchIds());
			setWatchesReady(true);
			return;
		}
		let cancelled = false;
		(async () => {
			try {
				let rows = (await listWatches()) as WatchRow[];
				if (!rows.length) {
					const cookieIds = readWatchIds();
					if (cookieIds.length) {
						rows = (await importWatches({
							data: { ids: cookieIds },
						})) as WatchRow[];
					}
				}
				if (cancelled) return;
				const next = applyWatchRows(rows);
				setWatchIds(next.ids);
				setWatchLanes(next.lanes);
				if (readCookieChoice() === "yes") writeWatchIds(next.ids);
			} catch {
				if (!cancelled && readCookieChoice() === "yes") {
					setWatchIds(readWatchIds());
				}
			} finally {
				if (!cancelled) setWatchesReady(true);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [signedIn, listWatches, importWatches]);

	function laneForId(id: string, hint?: NarrativeLane): NarrativeLane {
		if (hint) return hint;
		const card =
			narratives.find((n) => n.id === id) ??
			laneNarratives.find((n) => n.id === id) ??
			leaderboardNarratives.find((n) => n.id === id) ??
			outbreakDesk?.rows.find((r) => r.narrative.id === id)?.narrative ??
			(opened?.id === id ? opened : null);
		return card ? narrativeLane(card) : "early";
	}

	function toggleWatch(id: string, lane?: NarrativeLane) {
		const laneNow = laneForId(id, lane);
		if (!signedIn) {
			setWatchIds((prev) => {
				const next = prev.includes(id)
					? prev.filter((x) => x !== id)
					: [id, ...prev].slice(0, 40);
				if (cookieChoice === "yes" || readCookieChoice() === "yes") {
					writeWatchIds(next);
				}
				return next;
			});
			setWatchLanes((prev) => {
				if (prev[id]) {
					const { [id]: _, ...rest } = prev;
					return rest;
				}
				return { ...prev, [id]: laneNow };
			});
			return;
		}
		start(async () => {
			try {
				const rows = (await toggleWatchServer({
					data: { id, lane: laneNow },
				})) as WatchRow[];
				const next = applyWatchRows(rows);
				setWatchIds(next.ids);
				setWatchLanes(next.lanes);
				if (cookieChoice === "yes" || readCookieChoice() === "yes") {
					writeWatchIds(next.ids);
				}
			} catch {
				/* keep the previous list */
			}
		});
	}

	useEffect(() => {
		if (!signedIn || layout !== "board" || view === "watching") return;
		let cancelled = false;
		setLanesLoading(true);
		reloadLanes()
			.catch((e) => {
				if (cancelled) return;
				console.error("[pulse] dashboard load failed", e);
				setLoadError(
					"Pulse is busy on Cloudflare. Wait a moment and try again.",
				);
			})
			.finally(() => {
				if (!cancelled) setLanesLoading(false);
			});
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [signedIn, layout, source, view]);

	useEffect(() => {
		if (tab !== "leaderboard") return;
		let cancelled = false;
		setLeaderboardLoading(true);
		setLoadError(null);
		reloadLeaderboard()
			.catch((e) => {
				if (cancelled) return;
				console.error("[pulse] leaderboard load failed", e);
				setLoadError(
					"Pulse is busy on Cloudflare. Wait a moment and try again.",
				);
			})
			.finally(() => {
				if (!cancelled) setLeaderboardLoading(false);
			});
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [tab, lbMetric, lbWindow]);

	useEffect(() => {
		if (tab !== "outbreak") return;
		let cancelled = false;
		setOutbreakDeskLoading(true);
		setLoadError(null);
		reloadOutbreakDesk()
			.catch((e) => {
				if (cancelled) return;
				console.error("[pulse] outbreak desk load failed", e);
				setLoadError(
					"Pulse is busy on Cloudflare. Wait a moment and try again.",
				);
			})
			.finally(() => {
				if (!cancelled) setOutbreakDeskLoading(false);
			});
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [tab]);

	useEffect(() => {
		const id = window.setInterval(() => {
			if (document.visibilityState === "hidden") return;
			if (tab === "leaderboard") {
				reloadLeaderboard().catch(() => {
					/* next tick */
				});
				return;
			}
			if (tab === "outbreak") {
				reloadOutbreakDesk().catch(() => {
					/* next tick */
				});
				return;
			}
			reloadAll().catch(() => {
				/* cron keeps ingesting; the next reload can pick it up */
			});
			if (signedIn && layout === "board" && view !== "watching") {
				reloadLanes().catch(() => {
					/* next tick */
				});
			}
		}, BOARD_RELOAD_MS);
		return () => window.clearInterval(id);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [page, source, view, signedIn, layout, tab, lbMetric, lbWindow]);

	useEffect(() => {
		if (!selectedId) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setSelectedId(null);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [selectedId]);

	function setView(next: PulseView) {
		navigate({
			search: (prev) => ({ ...prev, view: next, page: 1 }),
		});
	}

	function setSource(next: SourceFilter) {
		navigate({
			search: (prev) => ({
				...prev,
				source: next,
				view: prev.view === "watching" ? "latest" : prev.view,
				page: 1,
			}),
		});
	}

	function setPage(next: number) {
		navigate({
			search: (prev) => ({ ...prev, page: next }),
		});
		window.scrollTo({ top: 0, behavior: "smooth" });
	}

	function setTab(next: "live" | "leaderboard" | "outbreak") {
		navigate({
			search: (prev) => ({ ...prev, tab: next }),
		});
	}

	function setLbMetric(next: LeaderboardMetric) {
		navigate({
			search: (prev) => ({ ...prev, lbMetric: next }),
		});
	}

	function setLbWindow(next: LeaderboardWindow) {
		navigate({
			search: (prev) => ({ ...prev, lbWindow: next }),
		});
	}

	function onRefresh() {
		if (!isAdmin) return;
		start(async () => {
			try {
				await refresh();
				if (tab === "leaderboard") {
					await reloadLeaderboard({ forceRefresh: true });
				} else if (tab === "outbreak") {
					await reloadOutbreakDesk({ forceRefresh: true });
				} else {
					await reloadAll();
					if (layout === "board") await reloadLanes();
				}
			} catch (e) {
				console.error("[pulse] refresh failed", e);
			}
		});
	}

	function onDropLaunch(narrativeId: string, launchId: string) {
		setMatchMsg(null);
		start(async () => {
			try {
				const next = await attachLaunch({
					data: { narrativeId, launchId },
				});
				setBoard((prev) => ({
					...prev,
					narratives: prev.narratives.map((n) => (n.id === next.id ? next : n)),
				}));
				setLaneNarratives((prev) =>
					prev.map((n) => (n.id === next.id ? next : n)),
				);
				setLeaderboardNarratives((prev) =>
					prev.map((n) => (n.id === next.id ? next : n)),
				);
				setSearchResult((prev) =>
					prev
						? {
								...prev,
								narratives: prev.narratives.map((n) =>
									n.id === next.id ? next : n,
								),
							}
						: null,
				);
				setCoins(await reloadCoins());
				setMatchMsg("Matched");
			} catch (e) {
				setMatchMsg(e instanceof Error ? e.message : String(e));
			}
		});
	}

	return (
		<AppShell onRefresh={isAdmin ? onRefresh : undefined} refreshing={pending}>
			<main className="mx-auto w-full max-w-7xl px-4 pb-10 pt-0 md:px-6 md:pb-14">
				<AdminCoinRail
					coins={coins}
					onCoinsChange={setCoins}
					readOnly={!isAdmin}
				/>
				<div className="flex flex-wrap items-end justify-between gap-4">
					<h1 className="max-w-4xl text-4xl leading-[1.08] font-bold tracking-tight text-foreground md:text-6xl">
						Pulse
					</h1>

					<div className="flex flex-wrap items-center gap-3">
						<div className="relative min-w-[16rem] sm:min-w-[22rem]">
							<Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
							<input
								type="search"
								value={searchInput}
								onChange={(e) => setSearchInput(e.target.value)}
								placeholder="Search narratives, $tickers, or CAs across all history…"
								className="w-full rounded-full border border-white/12 bg-black/40 py-2 pr-9 pl-9 text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/65 focus:border-brand/50"
							/>
							{searchInput ? (
								<button
									type="button"
									aria-label="Clear search"
									onClick={() => {
										setSearchInput("");
										setDebouncedQuery("");
										setSearchResult(null);
									}}
									className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
								>
									<X className="h-3.5 w-3.5" />
								</button>
							) : null}
						</div>

						<nav
							aria-label="Pulse submenu"
							className="inline-flex items-center rounded-full border border-white/10 bg-black/40 p-1"
						>
							<button
								type="button"
								onClick={() => setTab("live")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold tracking-wide transition-colors",
									tab === "live"
										? "border border-brand/40 bg-brand/15 text-brand"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								<Activity className="h-3.5 w-3.5" />
								Live Board
							</button>
							<button
								type="button"
								onClick={() => setTab("leaderboard")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold tracking-wide transition-colors",
									tab === "leaderboard"
										? "border border-brand/40 bg-brand/15 text-brand"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								<Trophy className="h-3.5 w-3.5" />
								Leaderboard
							</button>
							<button
								type="button"
								onClick={() => setTab("outbreak")}
								className={cn(
									"inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold tracking-wide transition-colors",
									tab === "outbreak"
										? "border border-red-500/45 bg-red-500/15 text-red-400"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								<Flame className="h-3.5 w-3.5" />
								Outbreak Desk
							</button>
						</nav>
					</div>
				</div>

				{debouncedQuery ? (
					<div className="mt-5">
						<div className="mb-4 flex flex-col gap-3 rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
							<div className="flex flex-wrap items-center justify-between gap-3">
								<div className="flex flex-wrap items-center gap-2">
									<button
										type="button"
										onClick={() => setSearchTab("narratives")}
										className={cn(
											"inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors",
											searchTab === "narratives"
												? "border-brand/40 bg-brand/15 text-brand"
												: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
										)}
									>
										Narratives
										<span className="ml-1 opacity-75">
											{searchResult
												? filteredSearchNarratives.length !==
													searchResult.narratives.length
													? `${filteredSearchNarratives.length}/${searchResult.narratives.length}`
													: searchResult.narratives.length
												: "…"}
										</span>
									</button>
									<button
										type="button"
										onClick={() => setSearchTab("coins")}
										className={cn(
											"inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors",
											searchTab === "coins"
												? "border-signal/40 bg-signal/15 text-signal"
												: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
										)}
									>
										Coins & Historical Lore
										<span className="ml-1 opacity-75">
											{searchResult
												? filteredSearchCoins.length !==
													searchResult.coins.length
													? `${filteredSearchCoins.length}/${searchResult.coins.length}`
													: searchResult.coins.length
												: "…"}
										</span>
									</button>
								</div>
								<div className="flex items-center gap-3 text-xs text-muted-foreground">
									<span>
										{searching
											? `Searching "${debouncedQuery}"…`
											: `Results for "${debouncedQuery}" (active + archived)`}
									</span>
									<button
										type="button"
										onClick={() => {
											setSearchInput("");
											setDebouncedQuery("");
											setSearchResult(null);
										}}
										className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-white/25"
									>
										Exit search
									</button>
								</div>
							</div>

							{searchTab === "narratives" ? (
								<div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/8 pt-3 text-xs">
									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
											Sort:
										</span>
										{(
											[
												{ id: "relevance" as const, label: "Best Match" },
												{ id: "recent" as const, label: "Most Recent" },
												{ id: "r0" as const, label: "Highest R₀" },
												{ id: "ath" as const, label: "Highest Token ATH" },
											] as const
										).map((opt) => (
											<button
												key={opt.id}
												type="button"
												onClick={() => setSearchSort(opt.id)}
												className={cn(
													"rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
													searchSort === opt.id
														? "border-brand/45 bg-brand/15 text-brand"
														: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>

									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
											Token:
										</span>
										{(
											[
												{ id: "all" as const, label: "All" },
												{ id: "with_token" as const, label: "Token Attached" },
												{ id: "no_token" as const, label: "No Token" },
											] as const
										).map((opt) => (
											<button
												key={opt.id}
												type="button"
												onClick={() => setSearchTokenFilter(opt.id)}
												className={cn(
													"rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
													searchTokenFilter === opt.id
														? "border-signal/45 bg-signal/15 text-signal"
														: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>

									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
											Stage:
										</span>
										{(
											[
												{
													id: "all" as const,
													label: "All",
													active: "border-white/25 bg-white/12 text-foreground",
												},
												{
													id: "early" as const,
													label: "Early",
													active: "border-signal/45 bg-signal/15 text-signal",
												},
												{
													id: "forming" as const,
													label: "Forming",
													active: "border-cool/45 bg-cool/15 text-cool",
												},
												{
													id: "outbreak" as const,
													label: "Outbreak",
													active: "border-red-500/45 bg-red-500/15 text-red-400",
												},
											] as const
										).map((opt) => (
											<button
												key={opt.id}
												type="button"
												onClick={() => setSearchStageFilter(opt.id)}
												className={cn(
													"rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
													searchStageFilter === opt.id
														? opt.active
														: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>

									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
											Source:
										</span>
										{(
											[
												{ id: "all" as const, label: "All" },
												{ id: "news" as const, label: "News" },
												{ id: "reddit" as const, label: "Reddit" },
												{ id: "x" as const, label: "x.com" },
												{ id: "youtube" as const, label: "YouTube" },
											] as const
										).map((opt) => (
											<button
												key={opt.id}
												type="button"
												onClick={() => setSearchSourceFilter(opt.id)}
												className={cn(
													"inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
													searchSourceFilter === opt.id
														? "border-brand/45 bg-brand/15 text-brand"
														: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
												)}
											>
												{opt.id !== "all" ? (
													<SourceMark
														source={opt.id}
														className="mr-1 h-3.5 w-3.5"
													/>
												) : null}
												{opt.label}
											</button>
										))}
									</div>

									{hasActiveNarrativeSearchFilters ? (
										<button
											type="button"
											onClick={() => {
												setSearchSort("relevance");
												setSearchTokenFilter("all");
												setSearchStageFilter("all");
												setSearchSourceFilter("all");
											}}
											className="ml-auto text-[11px] font-bold text-muted-foreground underline hover:text-foreground"
										>
											Reset filters
										</button>
									) : null}
								</div>
							) : (
								<div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/8 pt-3 text-xs">
									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
											Sort:
										</span>
										{(
											[
												{ id: "relevance" as const, label: "Best Match" },
												{ id: "recent" as const, label: "Most Recent" },
												{ id: "ath" as const, label: "Highest ATH" },
												{ id: "fdv" as const, label: "Highest Current FDV" },
											] as const
										).map((opt) => (
											<button
												key={opt.id}
												type="button"
												onClick={() => setSearchCoinSort(opt.id)}
												className={cn(
													"rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
													searchCoinSort === opt.id
														? "border-brand/45 bg-brand/15 text-brand"
														: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>

									<div className="flex flex-wrap items-center gap-1.5">
										<span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
											Filter:
										</span>
										{(
											[
												{ id: "all" as const, label: "All Coins" },
												{ id: "live" as const, label: "Live Only" },
												{ id: "dust" as const, label: "Dusted Only" },
												{ id: "with_lore" as const, label: "Has Attached Lore" },
											] as const
										).map((opt) => (
											<button
												key={opt.id}
												type="button"
												onClick={() => setSearchCoinFilter(opt.id)}
												className={cn(
													"rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors",
													searchCoinFilter === opt.id
														? "border-signal/45 bg-signal/15 text-signal"
														: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
												)}
											>
												{opt.label}
											</button>
										))}
									</div>

									{hasActiveCoinSearchFilters ? (
										<button
											type="button"
											onClick={() => {
												setSearchCoinSort("relevance");
												setSearchCoinFilter("all");
											}}
											className="ml-auto text-[11px] font-bold text-muted-foreground underline hover:text-foreground"
										>
											Reset filters
										</button>
									) : null}
								</div>
							)}
						</div>

						{searching && !searchResult ? (
							<div className="panel p-6 text-sm text-muted-foreground">
								Searching database…
							</div>
						) : searchTab === "narratives" ? (
							<div className="flex flex-col gap-3">
								{!searchResult || searchResult.narratives.length === 0 ? (
									<div className="panel p-6 text-sm text-muted-foreground">
										No narratives matched "{debouncedQuery}".{" "}
										{searchResult && searchResult.coins.length > 0 ? (
											<button
												type="button"
												onClick={() => setSearchTab("coins")}
												className="font-semibold text-brand underline"
											>
												View {searchResult.coins.length} matching coin(s)
											</button>
										) : null}
									</div>
								) : filteredSearchNarratives.length === 0 ? (
									<div className="panel flex flex-wrap items-center justify-between gap-3 p-6 text-sm text-muted-foreground">
										<span>
											No narratives matched your active filters (out of{" "}
											{searchResult.narratives.length} search hit
											{searchResult.narratives.length === 1 ? "" : "s"}).
										</span>
										<button
											type="button"
											onClick={() => {
												setSearchSort("relevance");
												setSearchTokenFilter("all");
												setSearchStageFilter("all");
												setSearchSourceFilter("all");
											}}
											className="font-semibold text-brand underline"
										>
											Clear filters
										</button>
									</div>
								) : (
									filteredSearchNarratives.map((n) => {
										const laneNow = narrativeLane(n);
										const from = watchLanes[n.id];
										return (
											<FeedCard
												key={n.id}
												narrative={n}
												watched={watchIds.includes(n.id)}
												onToggleWatch={() => toggleWatch(n.id, laneNow)}
												stageFrom={from && from !== laneNow ? from : undefined}
												stageTo={from && from !== laneNow ? laneNow : undefined}
												onOpen={() => {
													setSelectedId(n.id);
													setOpened(n);
												}}
												onDropLaunch={
													isAdmin
														? (launchId) => onDropLaunch(n.id, launchId)
														: undefined
												}
											/>
										);
									})
								)}
							</div>
						) : (
							<div className="flex flex-col gap-3">
								{!searchResult || searchResult.coins.length === 0 ? (
									<div className="panel p-6 text-sm text-muted-foreground">
										No coins matched "{debouncedQuery}".{" "}
										{searchResult && searchResult.narratives.length > 0 ? (
											<button
												type="button"
												onClick={() => setSearchTab("narratives")}
												className="font-semibold text-brand underline"
											>
												View {searchResult.narratives.length} matching
												narrative(s)
											</button>
										) : null}
									</div>
								) : filteredSearchCoins.length === 0 ? (
									<div className="panel flex flex-wrap items-center justify-between gap-3 p-6 text-sm text-muted-foreground">
										<span>
											No coins matched your active filters (out of{" "}
											{searchResult.coins.length} search hit
											{searchResult.coins.length === 1 ? "" : "s"}).
										</span>
										<button
											type="button"
											onClick={() => {
												setSearchCoinSort("relevance");
												setSearchCoinFilter("all");
											}}
											className="font-semibold text-brand underline"
										>
											Clear filters
										</button>
									</div>
								) : (
									filteredSearchCoins.map((c) => (
										<CoinCard
											key={c.id}
											coin={c}
											onJumpToNarrative={(narrativeId) => {
												void openNarrativeById(narrativeId);
											}}
										/>
									))
								)}
							</div>
						)}
					</div>
				) : tab === "outbreak" ? (
					<div className="mt-5">
						{loadError ? (
							<div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-muted-foreground">
								<p>{loadError}</p>
								<button
									type="button"
									className="btn-amber"
									onClick={() => {
										setOutbreakDeskLoading(true);
										setLoadError(null);
										// Soft reload first — forceRefresh can trip Worker CPU limits.
										reloadOutbreakDesk()
											.catch(() =>
												setLoadError(
													"Pulse is busy on Cloudflare. Wait a moment and try again.",
												),
											)
											.finally(() => setOutbreakDeskLoading(false));
									}}
								>
									Try again
								</button>
							</div>
						) : null}
						<PulseOutbreakDesk
							data={outbreakDesk}
							loading={outbreakDeskLoading}
							onRefresh={() => {
								setOutbreakDeskLoading(true);
								setLoadError(null);
								reloadOutbreakDesk()
									.catch(() =>
										setLoadError(
											"Pulse is busy on Cloudflare. Wait a moment and try again.",
										),
									)
									.finally(() => setOutbreakDeskLoading(false));
							}}
							onOpen={(n) => {
								setSelectedId(n.id);
								setOpened(n);
							}}
						/>
					</div>
				) : tab === "leaderboard" ? (
					<div className="mt-5">
						{loadError ? (
							<div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-muted-foreground">
								<p>{loadError}</p>
								<button
									type="button"
									className="btn-amber"
									onClick={() => {
										setLeaderboardLoading(true);
										setLoadError(null);
										reloadLeaderboard({ forceRefresh: true })
											.catch(() =>
												setLoadError(
													"Pulse is busy on Cloudflare. Wait a moment and try again.",
												),
											)
											.finally(() => setLeaderboardLoading(false));
									}}
								>
									Try again
								</button>
							</div>
						) : null}
						<PulseLeaderboard
							narratives={leaderboardNarratives}
							metric={lbMetric}
							window={lbWindow}
							updatedAt={leaderboardUpdatedAt}
							loading={leaderboardLoading}
							onMetricChange={setLbMetric}
							onWindowChange={setLbWindow}
							watchedIds={watchIds}
							watchLanes={watchLanes}
							onToggleWatch={(id, lane) => toggleWatch(id, lane)}
							onOpen={(n) => {
								setSelectedId(n.id);
								setOpened(n);
							}}
							onDropLaunch={
								isAdmin
									? (narrativeId, launchId) =>
											onDropLaunch(narrativeId, launchId)
									: undefined
							}
						/>
					</div>
				) : (
					<>
						<div className="mt-4 mb-3 flex flex-wrap items-center gap-2">
							{layout === "feed"
								? (
										[
											{
												id: "latest" as const,
												label: "Latest",
												hint: "New stories in the last 24h",
												count: viewCounts.latest,
												active: "border-brand/40 bg-brand/15 text-brand",
											},
											{
												id: "updated" as const,
												label: "Updated",
												hint: "Older stories refreshed in the last 24h",
												count: viewCounts.updated,
												active: "border-signal/40 bg-signal/15 text-signal",
											},
											{
												id: "highest" as const,
												label: "Highest",
												hint: "Highest R₀ among stories first seen in 24h",
												count: viewCounts.highest,
												active: "border-cool/40 bg-cool/15 text-cool",
											},
											{
												id: "archived" as const,
												label: "Archived",
												hint: "Not new and not updated in 24h",
												count: viewCounts.archived,
												active: "border-white/25 bg-white/10 text-foreground",
											},
										] as const
									).map((t) => (
										<button
											key={t.id}
											type="button"
											title={t.hint}
											onClick={() => setView(t.id)}
											className={cn(
												"rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors",
												view === t.id
													? t.active
													: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
											)}
										>
											{t.label}
											<span className="ml-1.5 opacity-70">{t.count}</span>
										</button>
									))
								: null}
							{matchMsg ? (
								<p className="text-xs text-muted-foreground">{matchMsg}</p>
							) : null}
						</div>

						<div className="mb-4 flex flex-wrap items-center gap-2">
							{(
								[
									{
										id: "all" as const,
										label: "All",
										count: counts.all,
										active: "border-brand/40 bg-brand/15 text-brand",
									},
									{
										id: "news" as const,
										label: "News",
										count: counts.news,
										active: "border-cool/40 bg-cool/15 text-cool",
									},
									{
										id: "reddit" as const,
										label: "Reddit",
										count: counts.reddit,
										active:
											"border-[#ff7a59]/40 bg-[#ff7a59]/15 text-[#ff7a59]",
									},
									{
										id: "x" as const,
										label: "x.com",
										count: counts.x,
										active: "border-cool/40 bg-cool/15 text-cool",
									},
									{
										id: "youtube" as const,
										label: "YouTube",
										count: counts.youtube,
										active:
											"border-[#ff4d4d]/40 bg-[#ff4d4d]/15 text-[#ff4d4d]",
									},
								] as const
							).map((t) => (
								<button
									key={t.id}
									type="button"
									onClick={() => setSource(t.id)}
									className={cn(
										"inline-flex items-center rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide transition-colors",
										source === t.id
											? t.active
											: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
									)}
								>
									{t.id !== "all" ? (
										<SourceMark source={t.id} className="mr-1.5 h-4 w-4" />
									) : null}
									{t.label}
									<span className="ml-1.5 opacity-70">{t.count}</span>
								</button>
							))}
							<button
								type="button"
								title="Stories you heart. Saved in a cookie on this browser."
								aria-pressed={view === "watching"}
								onClick={() =>
									setView(view === "watching" ? "latest" : "watching")
								}
								className={cn(
									"inline-flex items-center rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide transition-colors",
									view === "watching"
										? "border-[#c45368]/50 bg-[#c45368]/15 text-[#f6b7b4]"
										: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
								)}
							>
								<Eye className="mr-1.5 h-4 w-4" />
								Watched
								<span className="ml-1.5 opacity-70">{watchIds.length}</span>
							</button>
							{signedIn ? (
								<button
									type="button"
									aria-pressed={layout === "board"}
									aria-label="Multi-column narrative dashboard"
									title="Multi-column narrative dashboard"
									onClick={() => {
										const next = layout === "board" ? "feed" : "board";
										setLayout(next);
										localStorage.setItem(LAYOUT_KEY, next);
									}}
									className={cn(
										"ml-auto inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors",
										layout === "board"
											? "border-brand/40 bg-brand/15 text-brand"
											: "border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground",
									)}
								>
									<Columns3 className="h-4 w-4" />
								</button>
							) : null}
						</div>

						{loadError ? (
							<div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-sm text-muted-foreground">
								<p>{loadError}</p>
								<button
									type="button"
									className="btn-amber"
									onClick={() => {
										setLoadingBoard(true);
										setLoadError(null);
										reloadAll()
											.catch(() =>
												setLoadError(
													"Pulse is busy on Cloudflare. Wait a moment and try again.",
												),
											)
											.finally(() => setLoadingBoard(false));
									}}
								>
									Try again
								</button>
							</div>
						) : null}

						{signedIn && layout === "board" ? (
							<NarrativeBoard
								narratives={view === "watching" ? narratives : laneNarratives}
								loading={lanesLoading || (view === "watching" && loadingBoard)}
								watchedIds={watchIds}
								watchLanes={watchLanes}
								onToggleWatch={(id, lane) => toggleWatch(id, lane)}
								onOpen={(n) => {
									setSelectedId(n.id);
									setOpened(n);
								}}
								onDropLaunch={
									isAdmin
										? (narrativeId, launchId) =>
												onDropLaunch(narrativeId, launchId)
										: undefined
								}
							/>
						) : (
							<>
								<div className="flex flex-col gap-3">
									{loadingBoard && narratives.length === 0 ? (
										<div className="panel p-6 text-sm text-muted-foreground">
											Loading stories…
										</div>
									) : narratives.length === 0 ? (
										<div className="panel p-6 text-sm text-muted-foreground">
											{board.total === 0
												? view === "watching"
													? "No stories on your watch list yet. Heart one to keep it here."
													: view === "archived"
														? "No archived lore. Stories that stay Early past 24 hours, or go quiet for 24 hours, land here."
														: view === "updated"
															? "No older stories refreshed in the last 24h."
															: view === "highest"
																? "No stories first seen in the last 24h to rank by R₀."
																: source === "all"
																	? "No lore yet. Refresh to pull Google News, YouTube, and X (when keys are set)."
																	: source === "news"
																		? "No live News stories. Refresh to pull Google News RSS."
																		: source === "x"
																			? "No live X stories. Set X_BEARER_TOKEN (Basic+ with Recent Search) and Refresh."
																			: source === "youtube"
																				? "No live YouTube stories. Set YOUTUBE_API_KEY and Refresh."
																				: "No live Reddit stories yet."
												: "No stories on this page."}
										</div>
									) : (
										narratives.map((n) => {
											const laneNow = narrativeLane(n);
											const from = watchLanes[n.id];
											return (
												<FeedCard
													key={n.id}
													narrative={n}
													watched={watchIds.includes(n.id)}
													onToggleWatch={() => toggleWatch(n.id, laneNow)}
													stageFrom={
														from && from !== laneNow ? from : undefined
													}
													stageTo={
														from && from !== laneNow ? laneNow : undefined
													}
													onOpen={() => {
														setSelectedId(n.id);
														setOpened(n);
													}}
													onDropLaunch={
														isAdmin
															? (launchId) => onDropLaunch(n.id, launchId)
															: undefined
													}
												/>
											);
										})
									)}
								</div>

								{board.total > board.pageSize ? (
									<div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-5">
										<p className="text-xs text-muted-foreground">
											Page {page} of {totalPages} · {PAGE_SIZE} per page
										</p>
										<div className="flex items-center gap-2">
											<button
												type="button"
												disabled={!canPrev || pending}
												onClick={() => setPage(page - 1)}
												className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-white/20 disabled:opacity-40"
											>
												<ChevronLeft className="h-3.5 w-3.5" />
												Prev
											</button>
											<button
												type="button"
												disabled={!canNext || pending}
												onClick={() => setPage(page + 1)}
												className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-white/20 disabled:opacity-40"
											>
												Next
												<ChevronRight className="h-3.5 w-3.5" />
											</button>
										</div>
									</div>
								) : null}
							</>
						)}
					</>
				)}
			</main>

			{selected ? (
				<NarrativeDetail
					narrative={selected}
					isAdmin={isAdmin}
					view={view}
					watched={watchIds.includes(selected.id)}
					onToggleWatch={() => toggleWatch(selected.id)}
					onClose={() => setSelectedId(null)}
					onNarrativeChange={(next: NarrativeCard) => {
						setOpened(next);
						setBoard((prev) => ({
							...prev,
							narratives: prev.narratives.map((n) =>
								n.id === next.id ? next : n,
							),
						}));
						setLaneNarratives((prev) =>
							prev.map((n) => (n.id === next.id ? next : n)),
						);
						setLeaderboardNarratives((prev) =>
							prev.map((n) => (n.id === next.id ? next : n)),
						);
						setSearchResult((prev) =>
							prev
								? {
										...prev,
										narratives: prev.narratives.map((n) =>
											n.id === next.id ? next : n,
										),
									}
								: null,
						);
						if (signedIn) {
							start(async () => {
								try {
									setCoins(await reloadCoins());
								} catch {
									/* ignore */
								}
							});
						}
					}}
				/>
			) : null}
		</AppShell>
	);
}
