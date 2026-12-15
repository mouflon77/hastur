import { defaultPermissions } from "#/data/adminTypes";
import type {
	FeedItem,
	Launch,
	LifecycleSettings,
	MatchBrain,
	MatchExample,
	MatchExampleLabel,
	Narrative,
	NarrativeCard,
	RawLaunch,
	RawSignal,
	Signal,
} from "#/data/types";
import { coverFromSignals } from "#/lib/postCover";
import { displayBadges } from "#/lib/reddit";
import { newShareCode } from "#/lib/shareCode";
import { storyCopyKey } from "#/lib/storyLinks";
import { loginWeekStart } from "#/lib/terms";
import {
	emptyStorySplit,
	laneFromBands,
	storyLane,
	type LaneCoinSplit,
	type StoryLane,
} from "#/lib/tokenAnalytics";
import { preferLaunchMeta } from "#/modules/chain/enrich";
import { DEFAULT_MATCH_PROMPT } from "#/modules/index/matchBrief";

/** In-memory store used when D1 is unavailable. */
const store = {
	signals: [] as Signal[],
	narratives: [] as Narrative[],
	launches: [] as Launch[],
	narrativeSignals: [] as { narrative_id: string; signal_id: string }[],
	narrativeLaunches: [] as {
		narrative_id: string;
		launch_id: string;
		pinned: boolean;
	}[],
	ticks: [] as {
		id: string;
		launch_id: string;
		price_usd: number;
		mcap_usd: number | null;
		observed_at: string;
	}[],
	engagementTicks: [] as {
		id: string;
		signal_id: string;
		engagement: number;
		observed_at: string;
	}[],
	settings: {
		id: 1,
		ath_multiple: 2,
		dust_drawdown_pct: 90,
		dust_idle_hours: 24,
		dust_max_mcap_usd: 1000,
		tick_interval_minutes: 15,
		updated_at: new Date().toISOString(),
	} as LifecycleSettings,
	matchPrompt: DEFAULT_MATCH_PROMPT,
	matchMinScore: 18,
	matchUseGemini: true,
	matchUpdatedAt: new Date().toISOString(),
	matchExamples: [] as MatchExample[],
	matchRules: [] as import("#/data/types").MatchRule[],
	admins: [] as import("#/data/adminTypes").AdminUser[],
	adminPasswords: {} as Record<string, string>,
	passwordResets: [] as Array<{
		email: string;
		token_hash: string;
		expires_at: string;
	}>,
	members: [] as Array<{
		id: string;
		email: string;
		created_at: string;
		created_by: string | null;
		name: string | null;
		handleRevoked: boolean;
		termsVersion: string | null;
	}>,
	revokedHandles: [] as Array<{
		handle: string;
		email: string;
		revoked_at: string;
		revoked_by: string;
	}>,
	memberVisits: [] as Array<{ email: string; day: string }>,
	memberLogins: [] as Array<{ email: string; logged_at: string }>,
	dustLaneSince: new Date().toISOString(),
	returnWeekSince: new Date().toISOString(),
	dustLanes: [] as Array<{
		launch_id: string;
		dusted_at: string;
		launched_at: string;
		lane: "early" | "forming" | "outbreak";
	}>,
	onboarding: [] as Array<{
		email: string;
		question_id: string;
		option_id: string;
		updated_at: string;
	}>,
	accessRequests: [] as Array<{
		id: string;
		email: string;
		status: "pending" | "approved" | "declined";
		pumpfun_url: string | null;
		fomo_url: string | null;
		pons_url: string | null;
		created_at: string;
		decided_at: string | null;
		decided_by: string | null;
	}>,
	invites: [] as Array<{
		id: string;
		code: string;
		created_at: string;
		created_by: string;
		copied_at: string | null;
		activated_at: string | null;
		activated_by: string | null;
		activated_member_name: string | null;
	}>,
	loginCodes: [] as Array<{
		id: string;
		email: string;
		code_hash: string;
		expires_at: string;
		attempts: number;
		created_at: string;
	}>,
	agentRuns: [] as import("#/modules/agents/types").AgentRunRow[],
	grokStrategies: [] as import("#/modules/agents/types").GrokStrategy[],
	rssFeeds: [
		{
			id: "rss-google-viral",
			name: "Google News · viral & culture",
			url: "https://news.google.com/rss/search?q=viral+OR+meme+OR+internet+culture&hl=en-US&gl=US&ceid=US:en",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:00.000Z",
		},
		{
			id: "rss-google-tech",
			name: "Google News · technology",
			url: "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:01.000Z",
		},
		{
			id: "rss-bbc-tech",
			name: "BBC Technology",
			url: "https://feeds.bbci.co.uk/news/technology/rss.xml",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:02.000Z",
		},
		{
			id: "rss-reddit-culture",
			name: "Reddit · r/internetculture",
			url: "https://www.reddit.com/r/internetculture/.rss",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:03.000Z",
		},
		{
			id: "rss-bbc-front",
			name: "BBC News",
			url: "https://feeds.bbci.co.uk/news/rss.xml",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:04.000Z",
		},
		{
			id: "rss-bbc-entertainment",
			name: "BBC Entertainment & Arts",
			url: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:05.000Z",
		},
		{
			id: "rss-guardian-tech",
			name: "The Guardian · technology",
			url: "https://www.theguardian.com/technology/rss",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:06.000Z",
		},
		{
			id: "rss-verge",
			name: "The Verge",
			url: "https://www.theverge.com/rss/index.xml",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:07.000Z",
		},
		{
			id: "rss-npr-tech",
			name: "NPR · technology",
			url: "https://feeds.npr.org/1019/rss.xml",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:08.000Z",
		},
		{
			id: "rss-ars",
			name: "Ars Technica",
			url: "https://feeds.arstechnica.com/arstechnica/index",
			enabled: true,
			builtin: true,
			last_checked_at: null as string | null,
			last_ok: null as boolean | null,
			last_items: null as number | null,
			last_error: null as string | null,
			last_sample: null as string | null,
			created_at: "2026-01-01T00:00:09.000Z",
		},
	],
	embeddings: [] as { signal_id: string; model: string; vector: number[] }[],
	frameBaselines: [] as { frame: string; day: string; niche_hits: number }[],
};

function id() {
	return crypto.randomUUID();
}

export function memoryGetSettings(): LifecycleSettings {
	return { ...store.settings };
}

export function memoryUpdateSettings(
	patch: Partial<Omit<LifecycleSettings, "id" | "updated_at">>,
): LifecycleSettings {
	store.settings = {
		...store.settings,
		...patch,
		updated_at: new Date().toISOString(),
	};
	return memoryGetSettings();
}

function findMemorySignal(r: RawSignal): Signal | undefined {
	const byId = store.signals.find(
		(s) => s.source === r.source && s.source_id === r.source_id,
	);
	if (byId) return byId;
	if (r.source !== "news" && r.source !== "sports") return undefined;
	const want = storyCopyKey(r);
	return store.signals.find(
		(s) => s.source === r.source && storyCopyKey(s) === want,
	);
}

export function memoryUpsertSignals(raw: RawSignal[]): Signal[] {
	const out: Signal[] = [];
	const now = new Date().toISOString();
	for (const r of raw) {
		const existing = findMemorySignal(r);
		if (existing) {
			if (existing.source_id !== r.source_id) {
				const clash = store.signals.some(
					(s) =>
						s !== existing &&
						s.source === r.source &&
						s.source_id === r.source_id,
				);
				if (!clash) existing.source_id = r.source_id;
			}
			existing.body = r.body;
			existing.url = r.url ?? null;
			existing.entities = r.entities ?? [];
			existing.engagement = r.engagement ?? 0;
			// Keep original post time; virality over time comes from engagement ticks.
			out.push(existing);
			memoryAddEngagementTick(existing.id, existing.engagement, now);
		} else {
			const row: Signal = {
				id: id(),
				source: r.source,
				source_id: r.source_id,
				body: r.body,
				url: r.url ?? null,
				entities: r.entities ?? [],
				engagement: r.engagement ?? 0,
				occurred_at: r.occurred_at,
			};
			store.signals.push(row);
			out.push(row);
			// Seed virality from discovery time, not a week-old upload stamp.
			const postMs = new Date(r.occurred_at).getTime();
			const nowMs = Date.now();
			if (Number.isFinite(postMs) && nowMs - postMs <= 6 * 3600_000) {
				memoryAddEngagementTick(
					row.id,
					Math.max(1, row.engagement * 0.25),
					r.occurred_at,
				);
			} else {
				memoryAddEngagementTick(
					row.id,
					Math.max(1, row.engagement * 0.35),
					new Date(nowMs - 20 * 60_000).toISOString(),
				);
			}
			memoryAddEngagementTick(row.id, row.engagement, now);
		}
	}
	return out;
}

export function memoryAddEngagementTick(
	signalId: string,
	engagement: number,
	observedAt = new Date().toISOString(),
) {
	const nowMs = new Date(observedAt).getTime();
	const WINDOW = 5 * 60_000;
	const recent = store.engagementTicks
		.filter((t) => t.signal_id === signalId)
		.sort(
			(a, b) =>
				new Date(b.observed_at).getTime() - new Date(a.observed_at).getTime(),
		)[0];
	if (recent && nowMs - new Date(recent.observed_at).getTime() < WINDOW) {
		// One sample per 5m bucket — update in place so mass can rise and fall.
		recent.engagement = engagement;
		recent.observed_at = observedAt;
		return;
	}
	store.engagementTicks.push({
		id: id(),
		signal_id: signalId,
		engagement,
		observed_at: observedAt,
	});
	// Keep last ~200 ticks per signal
	const forSignal = store.engagementTicks.filter(
		(t) => t.signal_id === signalId,
	);
	if (forSignal.length > 200) {
		const drop = forSignal.length - 200;
		const removeIds = new Set(forSignal.slice(0, drop).map((t) => t.id));
		store.engagementTicks = store.engagementTicks.filter(
			(t) => !removeIds.has(t.id),
		);
	}
}

export function memorySignalsSince(
	iso: string,
	source?: import("#/data/types").SignalSource,
): Signal[] {
	const t = new Date(iso).getTime();
	return store.signals.filter((s) => {
		if (source && s.source !== source) return false;
		return new Date(s.occurred_at).getTime() >= t;
	});
}

export function memoryNarrativesInWindow(cutoffIso: string): Narrative[] {
	const cutoff = new Date(cutoffIso).getTime();
	return store.narratives
		.filter((n) => {
			const created = new Date(n.created_at).getTime();
			const updated = new Date(n.updated_at).getTime();
			return created >= cutoff || updated >= cutoff;
		})
		.sort((a, b) => {
			const aMissing = a.r0 == null && a.s_conv == null ? 0 : 1;
			const bMissing = b.r0 == null && b.s_conv == null ? 0 : 1;
			return (
				aMissing - bMissing ||
				new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime()
			);
		});
}

export function memoryEngagementTicksForSignals(signalIds: string[]) {
	const set = new Set(signalIds);
	return store.engagementTicks
		.filter((t) => set.has(t.signal_id))
		.sort(
			(a, b) =>
				new Date(a.observed_at).getTime() - new Date(b.observed_at).getTime(),
		);
}

export function memoryUpsertLaunches(raw: RawLaunch[]): Launch[] {
	const out: Launch[] = [];
	for (const r of raw) {
		const existing = store.launches.find(
			(l) =>
				l.venue === r.venue &&
				l.address.toLowerCase() === r.address.toLowerCase(),
		);
		const price = Number(r.price_usd);
		const open = Number.isFinite(price) && price > 0 ? price : null;
		if (existing) {
			const meta = preferLaunchMeta(r, existing);
			existing.name = meta.name;
			existing.symbol = meta.symbol;
			existing.uri = r.uri ?? null;
			if (
				open != null &&
				(existing.first_price_usd == null || existing.first_price_usd <= 0)
			) {
				existing.first_price_usd = open;
				existing.ath_usd = open;
				existing.ath_at = new Date().toISOString();
			}
			out.push(existing);
		} else {
			const row: Launch = {
				id: id(),
				venue: r.venue,
				chain: r.chain,
				address: r.address,
				name: r.name,
				symbol: r.symbol,
				uri: r.uri ?? null,
				description: null,
				socials: null,
				lifecycle_stage: r.lifecycle_stage ?? "launched",
				launched_at: r.launched_at,
				graduated_at: null,
				ath_usd: open,
				ath_at: open != null ? new Date().toISOString() : null,
				dust_at: null,
				first_price_usd: open,
				final_price_usd: null,
				final_mcap_usd: null,
				total_supply: null,
				final_fdv_usd: null,
				ath_fdv_usd: null,
				ath_fdv_at: null,
			};
			store.launches.push(row);
			out.push(row);
		}
	}
	return out;
}

export function memoryUpsertNarratives(
	rows: Array<
		Omit<
			Narrative,
			| "id"
			| "share_code"
			| "updated_at"
			| "created_at"
			| "s_conv"
			| "s_fringe"
			| "v_abn"
			| "r0"
			| "sentiment_band"
			| "bridge"
		> & {
			updated_at?: string;
			created_at?: string;
			signalIds?: string[];
			launchIds?: string[];
		}
	>,
): Narrative[] {
	const out: Narrative[] = [];
	for (const r of rows) {
		let row = store.narratives.find((n) => n.slug === r.slug);
		const now = new Date().toISOString();
		if (!row) {
			row = {
				id: id(),
				slug: r.slug,
				share_code: newShareCode(),
				title: r.title,
				thesis: r.thesis,
				category: r.category,
				stage: r.stage,
				attention: r.attention,
				gap: r.gap,
				velocity: r.velocity,
				s_conv: null,
				s_fringe: null,
				v_abn: null,
				r0: null,
				r0_peak: null,
				r0_peak_at: null,
				sentiment_band: null,
				bridge: false,
				lore_score: r.lore_score ?? 0,
				lore_type: r.lore_type ?? null,
				coin_hook: r.coin_hook ?? null,
				created_at: r.created_at ?? now,
				updated_at: r.updated_at ?? now,
			};
			store.narratives.push(row);
		} else {
			Object.assign(row, {
				title: r.title,
				thesis: r.thesis,
				category: r.category,
				stage: r.stage,
				attention: r.attention,
				gap: r.gap,
				velocity: r.velocity,
				lore_score: r.lore_score ?? 0,
				lore_type: r.lore_type ?? null,
				coin_hook: r.coin_hook ?? null,
				updated_at: r.updated_at ?? now,
				// never overwrite created_at on rematch
			});
		}
		if (r.signalIds) {
			for (const sid of r.signalIds) {
				if (
					!store.narrativeSignals.some(
						(x) => x.narrative_id === row!.id && x.signal_id === sid,
					)
				) {
					store.narrativeSignals.push({
						narrative_id: row.id,
						signal_id: sid,
					});
				}
			}
		}
		if (r.launchIds) {
			store.narrativeLaunches = store.narrativeLaunches.filter(
				(x) => x.narrative_id !== row!.id,
			);
			for (const lid of r.launchIds) {
				store.narrativeLaunches.push({
					narrative_id: row.id,
					launch_id: lid,
					pinned: false,
				});
			}
		}
		out.push(row);
	}
	return out;
}

/** Reset narrative index (used before re-cluster so blocked lore disappears). */
export function memoryClearNarratives() {
	store.narratives = [];
	store.narrativeSignals = [];
	store.narrativeLaunches = [];
}

export function memoryListPulse(): NarrativeCard[] {
	const out: NarrativeCard[] = [];
	const sorted = [...store.narratives].sort(
		(a, b) =>
			(b.r0 ?? -1) - (a.r0 ?? -1) ||
			(b.v_abn ?? -1) - (a.v_abn ?? -1) ||
			(b.lore_score ?? 0) - (a.lore_score ?? 0),
	);
	for (const n of sorted) {
		const links = store.narrativeLaunches.filter(
			(x) => x.narrative_id === n.id,
		);
		const pinnedById = new Map(links.map((x) => [x.launch_id, x.pinned]));
		const launchIds = links.map((x) => x.launch_id);
		const signalIds = store.narrativeSignals
			.filter((x) => x.narrative_id === n.id)
			.map((x) => x.signal_id);
		const launches = store.launches
			.filter((l) => launchIds.includes(l.id))
			.map((l) => ({ ...l, pinned: pinnedById.get(l.id) ?? false }));
		const linkedSignals = store.signals.filter(
			(s) =>
				signalIds.includes(s.id) &&
				!String(s.source_id).startsWith("demo-") &&
				s.source !== "tiktok" &&
				s.source !== "sports",
		);
		const sources = [...new Set(linkedSignals.map((s) => s.source))];
		if (!sources.length) continue;
		out.push({
			...n,
			launches,
			sources,
			source_meta: displayBadges(linkedSignals).map((source) => ({
				source,
				live: true,
			})),
			cover: coverFromSignals(linkedSignals),
			trend: "flat",
		});
	}
	return out;
}

export function memoryListFeed(): FeedItem[] {
	return [...store.signals]
		.sort(
			(a, b) =>
				new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime(),
		)
		.slice(0, 80)
		.map((s) => {
			const narrativeId = store.narrativeSignals.find(
				(x) => x.signal_id === s.id,
			)?.narrative_id;
			const narrative = store.narratives.find((n) => n.id === narrativeId);
			const launchIds = narrative
				? store.narrativeLaunches
						.filter((x) => x.narrative_id === narrative.id)
						.map((x) => x.launch_id)
				: [];
			return {
				...s,
				launches: store.launches.filter((l) => launchIds.includes(l.id)),
				narrative_title: narrative?.title ?? null,
			};
		});
}

export function memoryListLaunches(): Launch[] {
	return [...store.launches];
}

/** Strongest story band on each linked coin. Outbreak outranks the quieter bands. */
export function memoryLaunchStoryBands(): Map<string, string> {
	const rank: Record<string, number> = { outbreak: 3, endemic: 2, controlled: 1 };
	const bands = new Map<string, string>();
	for (const link of store.narrativeLaunches) {
		const band = store.narratives.find(
			(narrative) => narrative.id === link.narrative_id,
		)?.sentiment_band;
		if (!band || rank[band] == null) continue;
		const prev = bands.get(link.launch_id);
		if (!prev || rank[band] > (rank[prev] ?? 0)) bands.set(link.launch_id, band);
	}
	return bands;
}

export function memoryUpdateLaunch(
	launchId: string,
	patch: Partial<Launch>,
): Launch | null {
	const row = store.launches.find((l) => l.id === launchId);
	if (!row) return null;
	Object.assign(row, patch);
	return row;
}

export function memoryAddTick(
	launchId: string,
	price_usd: number,
	mcap_usd: number | null,
) {
	store.ticks.push({
		id: id(),
		launch_id: launchId,
		price_usd,
		mcap_usd,
		observed_at: new Date().toISOString(),
	});
}

export function memoryPruneTicks(launchId: string) {
	store.ticks = store.ticks.filter((t) => t.launch_id !== launchId);
}

export function memoryLatestTick(launchId: string) {
	return [...store.ticks]
		.filter((t) => t.launch_id === launchId)
		.sort(
			(a, b) =>
				new Date(b.observed_at).getTime() - new Date(a.observed_at).getTime(),
		)[0];
}

export function memoryTicksForLaunch(launchId: string) {
	return [...store.ticks]
		.filter((t) => t.launch_id === launchId)
		.sort(
			(a, b) =>
				new Date(a.observed_at).getTime() - new Date(b.observed_at).getTime(),
		);
}

export function memoryNarrativeById(id: string): Narrative | null {
	return store.narratives.find((n) => n.id === id) ?? null;
}

export function memoryKeepNarrativeSignals(
	narrativeId: string,
	keepIds: string[],
): void {
	const keep = new Set(keepIds);
	store.narrativeSignals = store.narrativeSignals.filter(
		(row) => row.narrative_id !== narrativeId || keep.has(row.signal_id),
	);
}

export function memorySignalsForNarrative(narrativeId: string): Signal[] {
	const signalIds = store.narrativeSignals
		.filter((x) => x.narrative_id === narrativeId)
		.map((x) => x.signal_id);
	return store.signals.filter((s) => signalIds.includes(s.id));
}

export function memorySignalsExcept(ids: string[]): Signal[] {
	const skip = new Set(ids);
	return store.signals.filter((s) => !skip.has(s.id));
}

export function memoryLaunchById(id: string): Launch | null {
	return store.launches.find((l) => l.id === id) ?? null;
}

export function memoryListNarrativesLite(): Array<{
	id: string;
	slug: string;
	title: string;
	thesis: string;
	coin_hook: string | null;
	entities: string[];
	bodies: string[];
}> {
	return store.narratives.map((n) => {
		const signalIds = store.narrativeSignals
			.filter((x) => x.narrative_id === n.id)
			.map((x) => x.signal_id);
		const signals = store.signals.filter((s) => signalIds.includes(s.id));
		return {
			id: n.id,
			slug: n.slug,
			title: n.title,
			thesis: n.thesis,
			coin_hook: n.coin_hook ?? null,
			entities: [...new Set(signals.flatMap((s) => s.entities))],
			bodies: signals.map((s) => s.body),
		};
	});
}

export function memorySetNarrativeLaunches(
	narrativeId: string,
	launchIds: string[],
	opts?: { preservePinned?: boolean },
) {
	const preserve = opts?.preservePinned !== false;
	const pinned = preserve
		? store.narrativeLaunches.filter(
				(x) => x.narrative_id === narrativeId && x.pinned,
			)
		: [];
	const pinnedIds = new Set(pinned.map((x) => x.launch_id));
	store.narrativeLaunches = store.narrativeLaunches.filter(
		(x) => x.narrative_id !== narrativeId,
	);
	for (const row of pinned) {
		store.narrativeLaunches.push(row);
	}
	for (const launch_id of launchIds) {
		if (pinnedIds.has(launch_id)) continue;
		store.narrativeLaunches.push({
			narrative_id: narrativeId,
			launch_id,
			pinned: false,
		});
	}
}

export function memoryPinNarrativeLaunch(
	narrativeId: string,
	launchId: string,
	pinned = true,
) {
	const existing = store.narrativeLaunches.find(
		(x) => x.narrative_id === narrativeId && x.launch_id === launchId,
	);
	if (existing) {
		existing.pinned = pinned;
		return;
	}
	store.narrativeLaunches.push({
		narrative_id: narrativeId,
		launch_id: launchId,
		pinned,
	});
}

export function memoryUnpinNarrativeLaunch(
	narrativeId: string,
	launchId: string,
) {
	store.narrativeLaunches = store.narrativeLaunches.filter(
		(x) => !(x.narrative_id === narrativeId && x.launch_id === launchId),
	);
}

export function memoryNarrativeLaunchIds(
	narrativeId: string,
): Array<{ launch_id: string; pinned: boolean }> {
	return store.narrativeLaunches.filter((x) => x.narrative_id === narrativeId);
}

export function memoryListEmbeddings(model: string, signalIds: string[]) {
	const want = new Set(signalIds);
	return store.embeddings.filter(
		(e) => e.model === model && want.has(e.signal_id),
	);
}

export function memoryPutEmbeddings(
	model: string,
	rows: Array<{ signal_id: string; vector: number[] }>,
) {
	for (const row of rows) {
		const existing = store.embeddings.find(
			(e) => e.signal_id === row.signal_id && e.model === model,
		);
		if (existing) existing.vector = row.vector;
		else
			store.embeddings.push({
				signal_id: row.signal_id,
				model,
				vector: row.vector,
			});
	}
}

export function memoryListFrameBaselines() {
	return store.frameBaselines.map((b) => ({ ...b }));
}

export function memoryUpsertFrameBaseline(
	frame: string,
	day: string,
	niche_hits: number,
) {
	const existing = store.frameBaselines.find(
		(b) => b.frame === frame && b.day === day,
	);
	if (existing) existing.niche_hits = niche_hits;
	else store.frameBaselines.push({ frame, day, niche_hits });
}

export function memoryApplySentiment(
	narrativeId: string,
	patch: Partial<
		Pick<
			Narrative,
			| "s_conv"
			| "s_fringe"
			| "v_abn"
			| "r0"
			| "r0_peak"
			| "r0_peak_at"
			| "sentiment_band"
			| "bridge"
			| "stage"
		>
	>,
) {
	const row = store.narratives.find((n) => n.id === narrativeId);
	if (!row) return;
	Object.assign(row, patch);
	if (
		patch.r0 != null &&
		Number.isFinite(patch.r0) &&
		(row.r0_peak == null || patch.r0 >= row.r0_peak)
	) {
		row.r0_peak = patch.r0;
		row.r0_peak_at = new Date().toISOString();
	}
}

export function memoryPatchNarrativeScores(
	narrativeId: string,
	patch: Partial<Pick<Narrative, "attention" | "gap" | "velocity" | "stage">>,
) {
	const row = store.narratives.find((n) => n.id === narrativeId);
	if (!row) return;
	Object.assign(row, patch, { updated_at: new Date().toISOString() });
}

export function memoryListMatchRules(): import("#/data/types").MatchRule[] {
	return [...store.matchRules]
		.sort(
			(a, b) =>
				Number(b.active) - Number(a.active) ||
				new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
		)
		.map((r) => ({ ...r }));
}

export function memoryUpsertMatchRule(input: {
	id?: string;
	kind?: import("#/data/types").MatchRuleKind;
	phrase?: string;
	coin_symbol?: string;
	coin_name?: string;
	coin_address?: string | null;
	rationale?: string;
	active?: boolean;
	created_by?: string | null;
}): import("#/data/types").MatchRule {
	const now = new Date().toISOString();
	const existing = input.id
		? store.matchRules.find((r) => r.id === input.id)
		: null;
	const row: import("#/data/types").MatchRule = {
		id: existing?.id ?? input.id ?? id(),
		kind: input.kind ?? existing?.kind ?? "positive",
		phrase: (input.phrase ?? existing?.phrase ?? "").trim(),
		coin_symbol: (input.coin_symbol ?? existing?.coin_symbol ?? "")
			.trim()
			.replace(/^\$/, "")
			.toUpperCase(),
		coin_name: (input.coin_name ?? existing?.coin_name ?? "").trim(),
		coin_address:
			input.coin_address !== undefined
				? input.coin_address?.trim() || null
				: (existing?.coin_address ?? null),
		rationale: (input.rationale ?? existing?.rationale ?? "").trim(),
		active: input.active ?? existing?.active ?? true,
		phrase_hash: existing?.phrase_hash ?? null,
		created_at: existing?.created_at ?? now,
		updated_at: now,
		created_by: input.created_by ?? existing?.created_by ?? null,
	};
	store.matchRules = [
		row,
		...store.matchRules.filter((r) => r.id !== row.id),
	].slice(0, 300);
	store.matchUpdatedAt = now;
	return { ...row };
}

export function memorySetMatchRuleActive(id: string, active: boolean): void {
	const row = store.matchRules.find((r) => r.id === id);
	if (!row) return;
	row.active = active;
	row.updated_at = new Date().toISOString();
	store.matchUpdatedAt = row.updated_at;
}

export function memoryDeleteMatchRule(id: string): boolean {
	const before = store.matchRules.length;
	store.matchRules = store.matchRules.filter((r) => r.id !== id);
	if (store.matchRules.length !== before) {
		store.matchUpdatedAt = new Date().toISOString();
		return true;
	}
	return false;
}

export function memoryGetMatchBrain(): MatchBrain {
	return {
		prompt: store.matchPrompt,
		min_score: store.matchMinScore,
		use_gemini: store.matchUseGemini,
		examples: [...store.matchExamples].sort(
			(a, b) =>
				new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
		),
		rules: memoryListMatchRules(),
		updated_at: store.matchUpdatedAt,
	};
}

export function memoryUpdateMatchBrain(patch: {
	prompt?: string;
	min_score?: number;
	use_gemini?: boolean;
}): MatchBrain {
	if (typeof patch.prompt === "string") store.matchPrompt = patch.prompt;
	if (typeof patch.min_score === "number")
		store.matchMinScore = patch.min_score;
	if (typeof patch.use_gemini === "boolean")
		store.matchUseGemini = patch.use_gemini;
	store.matchUpdatedAt = new Date().toISOString();
	return memoryGetMatchBrain();
}

export function memoryAddMatchExample(input: {
	label: MatchExampleLabel;
	lore_text: string;
	coin_symbol: string;
	coin_name?: string;
	coin_address?: string | null;
	understanding?: string | null;
	note?: string | null;
}): MatchExample {
	const row: MatchExample = {
		id: id(),
		label: input.label,
		lore_text: input.lore_text.trim(),
		coin_symbol: input.coin_symbol.trim().replace(/^\$/, "").toUpperCase(),
		coin_name: (input.coin_name ?? "").trim(),
		coin_address: input.coin_address?.trim() || null,
		understanding: input.understanding?.trim() || null,
		note: input.note?.trim() || null,
		created_at: new Date().toISOString(),
	};
	store.matchExamples.unshift(row);
	store.matchExamples = store.matchExamples.slice(0, 200);
	store.matchUpdatedAt = new Date().toISOString();
	return row;
}

export function memoryDeleteLaunch(launchId: string): boolean {
	const before = store.launches.length;
	store.launches = store.launches.filter((l) => l.id !== launchId);
	store.ticks = store.ticks.filter((t) => t.launch_id !== launchId);
	store.narrativeLaunches = store.narrativeLaunches.filter(
		(x) => x.launch_id !== launchId,
	);
	return store.launches.length < before;
}

export function memoryDeleteMatchExample(exampleId: string): boolean {
	const before = store.matchExamples.length;
	store.matchExamples = store.matchExamples.filter((e) => e.id !== exampleId);
	if (store.matchExamples.length !== before) {
		store.matchUpdatedAt = new Date().toISOString();
		return true;
	}
	return false;
}

export function memoryListAdmins(): import("#/data/adminTypes").AdminUser[] {
	return store.admins.map((a) => ({
		...a,
		permissions: { ...a.permissions },
		has_password: (store.adminPasswords[a.email] ?? "").startsWith("pbkdf2:"),
	}));
}

export function memoryPasswordHash(email: string): string | null {
	return store.adminPasswords[email.trim().toLowerCase()] ?? null;
}

export function memorySavePasswordHash(
	email: string,
	hash: string | null,
): void {
	const key = email.trim().toLowerCase();
	if (!hash) delete store.adminPasswords[key];
	else store.adminPasswords[key] = hash;
	const row = store.admins.find((a) => a.email === key);
	if (row) row.has_password = (hash ?? "").startsWith("pbkdf2:");
}

export function memoryCreatePasswordReset(
	email: string,
	tokenHash: string,
	expiresAt: string,
): void {
	const key = email.trim().toLowerCase();
	store.passwordResets = store.passwordResets.filter((r) => r.email !== key);
	store.passwordResets.push({
		email: key,
		token_hash: tokenHash,
		expires_at: expiresAt,
	});
}

export function memoryEmailForResetToken(
	tokenHash: string,
	nowIso: string,
): string | null {
	const row = store.passwordResets.find(
		(r) => r.token_hash === tokenHash && r.expires_at > nowIso,
	);
	return row?.email ?? null;
}

export function memoryConsumePasswordReset(tokenHash: string): void {
	store.passwordResets = store.passwordResets.filter(
		(r) => r.token_hash !== tokenHash,
	);
}

export function memoryUpsertAdmin(input: {
	email: string;
	role: import("#/data/adminTypes").AdminRole;
	permissions: import("#/data/adminTypes").AdminPermissions;
	createdBy: string;
}): import("#/data/adminTypes").AdminUser {
	const email = input.email.trim().toLowerCase();
	const existing = store.admins.find((a) => a.email === email);
	const now = new Date().toISOString();
	if (existing) {
		existing.role = input.role;
		existing.permissions = { ...input.permissions };
		existing.updated_at = now;
		return {
			...existing,
			permissions: { ...existing.permissions },
			has_password: (store.adminPasswords[email] ?? "").startsWith("pbkdf2:"),
		};
	}
	const row: import("#/data/adminTypes").AdminUser = {
		id: id(),
		email,
		role: input.role,
		permissions: { ...input.permissions },
		created_at: now,
		updated_at: now,
		created_by: input.createdBy,
		name: null,
		has_password: false,
	};
	store.admins.push(row);
	return { ...row, permissions: { ...row.permissions } };
}

export function memorySetAdminName(email: string, name: string) {
	const normalized = email.trim().toLowerCase();
	const takenMember = store.members.find(
		(m) => m.name?.toLowerCase() === name.toLowerCase(),
	);
	if (takenMember) throw new Error("That handle is already taken");
	const takenAdmin = store.admins.find(
		(a) =>
			a.email !== normalized && a.name?.toLowerCase() === name.toLowerCase(),
	);
	if (takenAdmin) throw new Error("That handle is already taken");
	let row = store.admins.find((a) => a.email === normalized);
	if (!row) {
		const now = new Date().toISOString();
		row = {
			id: id(),
			email: normalized,
			role: "super",
			permissions: defaultPermissions("super"),
			created_at: now,
			updated_at: now,
			created_by: null,
			name,
			has_password: false,
		};
		store.admins.push(row);
		return;
	}
	row.name = name;
	row.updated_at = new Date().toISOString();
}

export function memoryDeleteAdmin(email: string): void {
	const normalized = email.trim().toLowerCase();
	store.admins = store.admins.filter((a) => a.email !== normalized);
}

export function memoryInsertAgentRun(
	row: import("#/modules/agents/types").AgentRunRow,
): void {
	store.agentRuns.unshift(row);
	if (store.agentRuns.length > 20_000) store.agentRuns.length = 15_000;
}

export function memoryListAgentRuns(
	limit = 50,
): import("#/modules/agents/types").AgentRunRow[] {
	return store.agentRuns.slice(0, limit).map((r) => ({
		...r,
		detail: { ...r.detail },
	}));
}

export function memoryListActiveGrokStrategies(): import("#/modules/agents/types").GrokStrategy[] {
	return store.grokStrategies
		.filter((s) => s.active)
		.slice(0, 24)
		.map((s) => ({ ...s, exclusions: [...s.exclusions] }));
}

export function memoryReplaceGrokStrategies(
	strategies: Array<{
		name: string;
		query: string;
		theme?: string | null;
		exclusions?: string[];
	}>,
): number {
	for (const s of store.grokStrategies) s.active = false;
	const created_at = new Date().toISOString();
	let n = 0;
	for (const s of strategies.slice(0, 24)) {
		const query = s.query.trim();
		if (!query) continue;
		store.grokStrategies.unshift({
			id: id(),
			name: (s.name || "strategy").slice(0, 80),
			query: query.slice(0, 400),
			theme: s.theme?.slice(0, 120) ?? null,
			exclusions: [...(s.exclusions ?? [])],
			active: true,
			created_at,
		});
		n += 1;
	}
	if (store.grokStrategies.length > 80) store.grokStrategies.length = 80;
	return n;
}

export type MemoryRssFeed = (typeof store.rssFeeds)[number];

export function memoryListRssFeeds(): MemoryRssFeed[] {
	return store.rssFeeds.map((f) => ({ ...f }));
}

export function memoryNextRssFeed(): MemoryRssFeed | null {
	const enabled = store.rssFeeds.filter((f) => f.enabled);
	if (!enabled.length) return null;
	const ranked = [...enabled].sort((a, b) => {
		if (a.last_checked_at == null && b.last_checked_at != null) return -1;
		if (a.last_checked_at != null && b.last_checked_at == null) return 1;
		if (a.last_checked_at != null && b.last_checked_at != null) {
			const byCheck = a.last_checked_at.localeCompare(b.last_checked_at);
			if (byCheck !== 0) return byCheck;
		}
		return a.created_at.localeCompare(b.created_at);
	});
	const feed = ranked[0];
	return feed ? { ...feed } : null;
}

export function memoryAddRssFeed(name: string, url: string): MemoryRssFeed {
	if (store.rssFeeds.some((f) => f.url === url)) {
		throw new Error("That feed is already listed");
	}
	const feed: MemoryRssFeed = {
		id: id(),
		name,
		url,
		enabled: true,
		builtin: false,
		last_checked_at: null,
		last_ok: null,
		last_items: null,
		last_error: null,
		last_sample: null,
		created_at: new Date().toISOString(),
	};
	store.rssFeeds.push(feed);
	return { ...feed };
}

export function memorySetRssFeedEnabled(id: string, enabled: boolean) {
	const feed = store.rssFeeds.find((f) => f.id === id);
	if (feed) feed.enabled = enabled;
}

export function memoryDeleteRssFeed(id: string) {
	const feed = store.rssFeeds.find((f) => f.id === id);
	if (!feed) return;
	if (feed.builtin) {
		throw new Error("Built-in feeds stay in the list. Turn one off instead.");
	}
	store.rssFeeds = store.rssFeeds.filter((f) => f.id !== id);
}

export function memoryListMembers() {
	const since = loginWeekStart();
	return store.members.map((member) => ({
		...member,
		loginsThisWeek: store.memberLogins
			.filter((row) => row.email === member.email && row.logged_at >= since)
			.map((row) => row.logged_at)
			.sort((a, b) => (a < b ? 1 : -1)),
	}));
}

export function memoryRecordMemberVisits(email: string, days: string[]) {
	for (const day of days) {
		if (
			store.memberVisits.some((row) => row.email === email && row.day === day)
		) {
			continue;
		}
		store.memberVisits.push({ email, day });
	}
}

export function memoryDeleteMemberVisits(email: string) {
	store.memberVisits = store.memberVisits.filter((row) => row.email !== email);
}

export function memoryAcceptMemberTerms(email: string, version: string) {
	const row = store.members.find((member) => member.email === email);
	if (row) row.termsVersion = version;
}

export function memoryRecordMemberLogin(email: string) {
	store.memberLogins.push({ email, logged_at: new Date().toISOString() });
}

export function memoryListOnboardingEmails(questionCount: number): string[] {
	const byEmail = new Map<string, Set<string>>();
	for (const row of store.onboarding) {
		const set = byEmail.get(row.email) ?? new Set<string>();
		set.add(row.question_id);
		byEmail.set(row.email, set);
	}
	return [...byEmail.entries()]
		.filter(([, questions]) => questions.size >= questionCount)
		.map(([email]) => email);
}

export function memoryReturnWeekSince(): string {
	return store.returnWeekSince;
}

export function memoryAccountOpenedDays(): Array<[string, string]> {
	const rows: Array<[string, string]> = [];
	for (const member of store.members) {
		if (member.created_at)
			rows.push([member.email, member.created_at.slice(0, 10)]);
	}
	for (const admin of store.admins) {
		if (admin.created_at)
			rows.push([admin.email, admin.created_at.slice(0, 10)]);
	}
	return rows;
}

export function memoryMemberVisitDayList(): Array<[string, string[]]> {
	const byEmail = new Map<string, string[]>();
	for (const row of store.memberVisits) {
		const list = byEmail.get(row.email) ?? [];
		list.push(row.day);
		byEmail.set(row.email, list);
	}
	return [...byEmail.entries()];
}

export function memoryMemberVisitDays(): Array<[string, number]> {
	const byEmail = new Map<string, number>();
	for (const row of store.memberVisits) {
		byEmail.set(row.email, (byEmail.get(row.email) ?? 0) + 1);
	}
	return [...byEmail.entries()];
}

export function memoryAddMember(email: string, createdBy: string) {
	const existing = store.members.find((m) => m.email === email);
	if (existing) return { ...existing, loginsThisWeek: [] as string[] };
	const row = {
		id: id(),
		email,
		created_at: new Date().toISOString(),
		created_by: createdBy,
		name: null as string | null,
		handleRevoked: false,
		termsVersion: null as string | null,
	};
	store.members.push(row);
	return { ...row, loginsThisWeek: [] as string[] };
}

export function memorySetMemberName(email: string, name: string) {
	const row = store.members.find((m) => m.email === email);
	if (!row) throw new Error("Account not found");
	const taken = store.members.find(
		(m) => m.email !== email && m.name?.toLowerCase() === name.toLowerCase(),
	);
	if (taken) throw new Error("That handle is already taken");
	const takenAdmin = store.admins.find(
		(a) => a.name?.toLowerCase() === name.toLowerCase(),
	);
	if (takenAdmin) throw new Error("That handle is already taken");
	if (
		store.revokedHandles.some(
			(row) => row.handle.toLowerCase() === name.toLowerCase(),
		)
	) {
		throw new Error("That handle is not available");
	}
	row.name = name;
	row.handleRevoked = false;
}

export function memoryIsHandleRevoked(name: string): boolean {
	const key = name.trim().toLowerCase();
	return store.revokedHandles.some((row) => row.handle.toLowerCase() === key);
}

export function memoryRevokeMemberHandle(
	email: string,
	revokedBy: string,
): void {
	const row = store.members.find((member) => member.email === email);
	if (!row?.name) throw new Error("This member has no handle to revoke");
	const handle = row.name;
	const existing = store.revokedHandles.find(
		(item) => item.handle.toLowerCase() === handle.toLowerCase(),
	);
	const revoked_at = new Date().toISOString();
	if (existing) {
		existing.email = email;
		existing.revoked_at = revoked_at;
		existing.revoked_by = revokedBy;
	} else {
		store.revokedHandles.push({
			handle,
			email,
			revoked_at,
			revoked_by: revokedBy,
		});
	}
	row.name = null;
	row.handleRevoked = true;
}

export function memoryDeleteMember(email: string) {
	store.members = store.members.filter((m) => m.email !== email);
	store.onboarding = store.onboarding.filter((row) => row.email !== email);
	store.memberVisits = store.memberVisits.filter((row) => row.email !== email);
	store.memberLogins = store.memberLogins.filter((row) => row.email !== email);
}

export function memoryListOnboarding(email: string) {
	return store.onboarding
		.filter((row) => row.email === email)
		.map((row) => ({ ...row }));
}

export function memoryUpsertOnboarding(
	email: string,
	questionId: string,
	optionId: string,
) {
	const updated_at = new Date().toISOString();
	const existing = store.onboarding.find(
		(row) => row.email === email && row.question_id === questionId,
	);
	if (existing) {
		existing.option_id = optionId;
		existing.updated_at = updated_at;
		return;
	}
	store.onboarding.push({
		email,
		question_id: questionId,
		option_id: optionId,
		updated_at,
	});
}

export function memoryListInvites() {
	return [...store.invites]
		.sort((a, b) => b.created_at.localeCompare(a.created_at))
		.map((row) => {
			const member = row.activated_by
				? store.members.find((m) => m.email === row.activated_by)
				: null;
			return {
				...row,
				activated_member_name:
					member?.name ?? row.activated_member_name ?? null,
			};
		});
}

export function memoryPeekInvite(code: string) {
	const row = store.invites.find((item) => item.code === code);
	return row ? { ...row } : null;
}

export function memoryMarkInviteCopied(id: string) {
	const row = store.invites.find((item) => item.id === id);
	if (!row || row.activated_at) return;
	if (!row.copied_at) row.copied_at = new Date().toISOString();
}

export function memoryClaimInvite(code: string, email: string) {
	const row = store.invites.find((item) => item.code === code);
	if (!row || row.activated_at) {
		throw new Error("That invite code is invalid or already used");
	}
	row.activated_at = new Date().toISOString();
	row.activated_by = email;
	const member = store.members.find((m) => m.email === email);
	row.activated_member_name = member?.name ?? null;
}

export function memoryListAccessRequests() {
	return store.accessRequests.map((row) => ({ ...row }));
}

export function memorySubmitAccessRequest(
	email: string,
	profiles: {
		pumpfun_url: string | null;
		fomo_url: string | null;
		pons_url: string | null;
	},
) {
	const existing = store.accessRequests.find((row) => row.email === email);
	if (existing?.status === "pending") {
		existing.pumpfun_url = profiles.pumpfun_url;
		existing.fomo_url = profiles.fomo_url;
		existing.pons_url = profiles.pons_url;
		return { ...existing };
	}
	const created_at = new Date().toISOString();
	if (!existing) {
		const row = {
			id: id(),
			email,
			status: "pending" as const,
			pumpfun_url: profiles.pumpfun_url,
			fomo_url: profiles.fomo_url,
			pons_url: profiles.pons_url,
			created_at,
			decided_at: null,
			decided_by: null,
		};
		store.accessRequests.unshift(row);
		return { ...row };
	}
	existing.status = "pending";
	existing.pumpfun_url = profiles.pumpfun_url;
	existing.fomo_url = profiles.fomo_url;
	existing.pons_url = profiles.pons_url;
	existing.created_at = created_at;
	existing.decided_at = null;
	existing.decided_by = null;
	return { ...existing };
}

export function memoryDecideAccessRequest(
	email: string,
	status: "approved" | "declined",
	decidedBy: string,
) {
	const row = store.accessRequests.find((item) => item.email === email);
	if (!row) throw new Error("That request was not found");
	row.status = status;
	row.decided_at = new Date().toISOString();
	row.decided_by = decidedBy;
}

export function memoryInsertInvites(
	batch: Array<(typeof store.invites)[number]>,
) {
	for (const row of batch) {
		if (store.invites.some((item) => item.code === row.code)) {
			throw new Error("Could not generate a unique invite code");
		}
	}
	store.invites.unshift(
		...batch.map((row) => ({
			...row,
			copied_at: row.copied_at ?? null,
			activated_member_name: row.activated_member_name ?? null,
		})),
	);
	return batch.map((row) => ({ ...row }));
}

export function memoryOnboardingCounts() {
	const counts = new Map<string, number>();
	for (const row of store.onboarding) {
		const key = `${row.question_id}\0${row.option_id}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return [...counts.entries()].map(([key, count]) => {
		const [question_id, option_id] = key.split("\0");
		return { question_id, option_id, count };
	});
}

export function memoryListLoginCodes(email: string) {
	return store.loginCodes
		.filter((c) => c.email === email)
		.sort((a, b) => b.created_at.localeCompare(a.created_at))
		.map((c) => ({ ...c }));
}

export function memoryInsertLoginCode(row: (typeof store.loginCodes)[number]) {
	store.loginCodes.unshift({ ...row });
}

export function memoryUpdateLoginCode(
	idOrEmail: string,
	patch: { bump?: boolean; clearEmail?: boolean; remove?: boolean },
): number {
	if (patch.clearEmail) {
		store.loginCodes = store.loginCodes.filter((c) => c.email !== idOrEmail);
		return 0;
	}
	if (patch.remove) {
		store.loginCodes = store.loginCodes.filter((c) => c.id !== idOrEmail);
		return 0;
	}
	const row = store.loginCodes.find((c) => c.id === idOrEmail);
	if (!row) return 5;
	if (patch.bump) row.attempts += 1;
	return row.attempts;
}

export function memoryRecordDustLane(
	launchId: string,
	launchedAt: string,
	dustedAt: string,
) {
	if (store.dustLanes.some((row) => row.launch_id === launchId)) return;
	const links = store.narrativeLaunches.filter(
		(link) => link.launch_id === launchId,
	);
	if (!links.length) return;
	const bands = links.map(
		(link) =>
			store.narratives.find((item) => item.id === link.narrative_id)
				?.sentiment_band,
	);
	store.dustLanes.push({
		launch_id: launchId,
		dusted_at: dustedAt,
		launched_at: launchedAt,
		lane: laneFromBands(bands),
	});
}

export function memoryDustLaneRows(cutoff: string | null): {
	since: string;
	events: Array<{
		dusted_at: string;
		launched_at: string;
		lane: "early" | "forming" | "outbreak";
	}>;
} {
	const since = store.dustLaneSince;
	return {
		since,
		events: store.dustLanes
			.filter((row) => {
				if (row.dusted_at < since) return false;
				if (cutoff && row.dusted_at < cutoff) return false;
				const launch = store.launches.find((item) => item.id === row.launch_id);
				const ath = launch?.ath_usd ?? 0;
				const finalPrice = launch?.final_price_usd ?? 0;
				if (!(ath > 0) || !(finalPrice > 0)) return false;
				const linked = store.narrativeLaunches.some(
					(link) => link.launch_id === row.launch_id,
				);
				if (!linked) return false;
				const drop = ((ath - finalPrice) / ath) * 100;
				return drop >= store.settings.dust_drawdown_pct;
			})
			.map((row) => ({
				dusted_at: row.dusted_at,
				launched_at: row.launched_at,
				lane: row.lane,
			})),
	};
}

export function memoryStoryCoinSplit(
	cutoff: string | null,
): Record<StoryLane, LaneCoinSplit> {
	const split = emptyStorySplit();
	const linked = new Set(
		store.narrativeLaunches.map((link) => link.narrative_id),
	);
	for (const narrative of store.narratives) {
		if (cutoff && narrative.updated_at < cutoff) continue;
		const lane = storyLane(narrative.sentiment_band);
		split[lane][linked.has(narrative.id) ? "coin" : "none"] += 1;
	}
	return split;
}

export function memoryTokenAnalyticsRows(cutoff: string | null): {
	launches: Array<{
		id: string;
		lifecycle_stage: string;
		launched_at: string;
		dust_at: string | null;
		ath_fdv_usd: number | null;
		ath_fdv_at: string | null;
	}>;
	links: Array<{
		launch_id: string;
		sentiment_band: string | null;
		source: string | null;
		source_id: string | null;
		url: string | null;
	}>;
	athPeaks: Array<{
		launched_at: string;
		ath_fdv_at: string;
		ath_fdv_usd: number;
	}>;
} {
	const linkedIds = new Set(
		store.narrativeLaunches.map((link) => link.launch_id),
	);
	const launches = store.launches
		.filter(
			(launch) =>
				linkedIds.has(launch.id) &&
				(!cutoff || launch.launched_at >= cutoff),
		)
		.map((launch) => ({
			id: launch.id,
			lifecycle_stage: launch.lifecycle_stage,
			launched_at: launch.launched_at,
			dust_at: launch.dust_at,
			ath_fdv_usd: launch.ath_fdv_usd,
			ath_fdv_at: launch.ath_fdv_at,
		}));
	const athPeaks = store.launches
		.filter(
			(launch) =>
				linkedIds.has(launch.id) &&
				launch.ath_fdv_at != null &&
				launch.ath_fdv_usd != null &&
				launch.ath_fdv_usd > 0 &&
				(!cutoff || launch.ath_fdv_at >= cutoff),
		)
		.map((launch) => ({
			launched_at: launch.launched_at,
			ath_fdv_at: launch.ath_fdv_at!,
			ath_fdv_usd: launch.ath_fdv_usd!,
		}));
	const ids = new Set(launches.map((launch) => launch.id));
	const links: Array<{
		launch_id: string;
		sentiment_band: string | null;
		source: string | null;
		source_id: string | null;
		url: string | null;
	}> = [];
	for (const link of store.narrativeLaunches) {
		if (!ids.has(link.launch_id)) continue;
		const narrative = store.narratives.find(
			(item) => item.id === link.narrative_id,
		);
		const signalIds = new Set(
			store.narrativeSignals
				.filter((row) => row.narrative_id === link.narrative_id)
				.map((row) => row.signal_id),
		);
		const signals = store.signals.filter((signal) => signalIds.has(signal.id));
		if (!signals.length) {
			links.push({
				launch_id: link.launch_id,
				sentiment_band: narrative?.sentiment_band ?? null,
				source: null,
				source_id: null,
				url: null,
			});
			continue;
		}
		for (const signal of signals) {
			links.push({
				launch_id: link.launch_id,
				sentiment_band: narrative?.sentiment_band ?? null,
				source: signal.source,
				source_id: signal.source_id,
				url: signal.url,
			});
		}
	}
	return { launches, links, athPeaks };
}

export function memoryRecordRssProbe(
	url: string,
	result: {
		ok: boolean;
		items: number;
		error: string | null;
		sample: string | null;
	},
) {
	const feed = store.rssFeeds.find((f) => f.url === url);
	if (!feed) return;
	feed.last_checked_at = new Date().toISOString();
	feed.last_ok = result.ok;
	feed.last_items = result.items;
	feed.last_error = result.error;
	feed.last_sample = result.sample;
}
