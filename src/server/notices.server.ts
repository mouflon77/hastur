import {
	dbAll,
	dbAllInChunks,
	dbFirst,
	dbRun,
	getDb,
	type HasturDb,
	newId,
	nowIso,
} from "#/data/db";
import {
	cleanWatchIds,
	type InboxNotice,
	milestoneCopy,
	type NoticeKind,
	type NoticePrefs,
	type NoticeTrend,
	narrativeMilestones,
	NEAR_R0,
	X_IMPRESSION_ALERT,
} from "#/lib/notices";
import {
	buildMentionSeries,
	impressionDirection,
} from "#/modules/index/overlay";
import { sendWebPush, vapidPublicKey } from "#/server/webPush.server";

let schemaReady: Promise<void> | null = null;

export function ensureNotificationSchema(db: HasturDb): Promise<void> {
	if (!schemaReady) {
		schemaReady = applyNotificationSchema(db).catch((error) => {
			schemaReady = null;
			throw error;
		});
	}
	return schemaReady;
}

async function applyNotificationSchema(db: HasturDb): Promise<void> {
	const statements = [
		`CREATE TABLE IF NOT EXISTS notification_watches (
       email TEXT NOT NULL COLLATE NOCASE,
       narrative_id TEXT NOT NULL,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       PRIMARY KEY (email, narrative_id)
     )`,
		`CREATE INDEX IF NOT EXISTS notification_watches_narrative
       ON notification_watches (narrative_id)`,
		`CREATE TABLE IF NOT EXISTS narrative_notice_state (
       narrative_id TEXT PRIMARY KEY NOT NULL,
       trend TEXT NOT NULL,
       band TEXT,
       updated_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
		`CREATE TABLE IF NOT EXISTS notification_prefs (
       email TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
       watches INTEGER NOT NULL DEFAULT 1,
       launches INTEGER NOT NULL DEFAULT 1,
       messages INTEGER NOT NULL DEFAULT 1
     )`,
		`CREATE TABLE IF NOT EXISTS push_subscriptions (
       endpoint TEXT PRIMARY KEY NOT NULL,
       email TEXT NOT NULL COLLATE NOCASE,
       p256dh TEXT NOT NULL,
       auth TEXT NOT NULL,
       created_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
		`CREATE INDEX IF NOT EXISTS push_subscriptions_email
       ON push_subscriptions (email)`,
		`CREATE TABLE IF NOT EXISTS notifications (
       id TEXT PRIMARY KEY NOT NULL,
       email TEXT NOT NULL COLLATE NOCASE,
       kind TEXT NOT NULL,
       title TEXT NOT NULL,
       body TEXT NOT NULL,
       href TEXT,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       read_at TEXT
     )`,
		`CREATE INDEX IF NOT EXISTS notifications_email_created
       ON notifications (email, created_at DESC)`,
		`CREATE TABLE IF NOT EXISTS admin_broadcasts (
       id TEXT PRIMARY KEY NOT NULL,
       title TEXT NOT NULL,
       body TEXT NOT NULL,
       created_by TEXT NOT NULL,
       created_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
		`CREATE TABLE IF NOT EXISTS launch_notices (
       launch_id TEXT PRIMARY KEY NOT NULL,
       noticed_at TEXT NOT NULL DEFAULT (datetime('now'))
     )`,
	];
	for (const sql of statements) await dbRun(db, sql);
	await ensureColumn(
		db,
		"narrative_notice_state",
		"r0",
		`ALTER TABLE narrative_notice_state ADD COLUMN r0 REAL`,
	);
	await ensureColumn(
		db,
		"narrative_notice_state",
		"x_alerted",
		`ALTER TABLE narrative_notice_state ADD COLUMN x_alerted INTEGER NOT NULL DEFAULT 0`,
	);
	await ensureColumn(
		db,
		"signals",
		"impression_count",
		`ALTER TABLE signals ADD COLUMN impression_count INTEGER`,
	);
	await ensureColumn(
		db,
		"notification_prefs",
		"mail",
		`ALTER TABLE notification_prefs ADD COLUMN mail INTEGER NOT NULL DEFAULT 0`,
	);
	await ensureColumn(
		db,
		"notification_watches",
		"lane_at_watch",
		`ALTER TABLE notification_watches ADD COLUMN lane_at_watch TEXT`,
	);
	for (const column of ["near", "forming", "outbreak", "reach"] as const) {
		const added = await ensureColumn(
			db,
			"notification_prefs",
			column,
			`ALTER TABLE notification_prefs ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 1`,
		);
		if (added) {
			await dbRun(db, `UPDATE notification_prefs SET ${column} = watches`);
		}
	}
}

async function ensureColumn(
	db: HasturDb,
	table: string,
	column: string,
	ddl: string,
): Promise<boolean> {
	const cols = await dbAll<{ name: string }>(db, `PRAGMA table_info(${table})`);
	if (cols.some((col) => col.name === column)) return false;
	try {
		await dbRun(db, ddl);
		return true;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (/duplicate column/i.test(message)) return false;
		throw error;
	}
}

const DEFAULT_PREFS: NoticePrefs = {
	near: true,
	forming: true,
	outbreak: true,
	reach: true,
	messages: true,
	mail: false,
};

function flag(value: unknown): boolean {
	return value === true || value === 1 || value === "1";
}

type PrefFlags = {
	near: number;
	forming: number;
	outbreak: number;
	reach: number;
	messages: number;
	mail: number;
};

async function readPrefs(db: HasturDb, email: string): Promise<NoticePrefs> {
	const row = await dbFirst<PrefFlags>(
		db,
		`SELECT near, forming, outbreak, reach, messages, mail FROM notification_prefs WHERE email = ?`,
		[email],
	);
	if (!row) return DEFAULT_PREFS;
	return prefsFromRow(row);
}

function prefsFromRow(row: PrefFlags): NoticePrefs {
	return {
		near: flag(row.near),
		forming: flag(row.forming),
		outbreak: flag(row.outbreak),
		reach: flag(row.reach),
		messages: flag(row.messages),
		mail: flag(row.mail),
	};
}

export async function inboxForEmail(email: string): Promise<{
	notices: InboxNotice[];
	unread: number;
	prefs: NoticePrefs;
	push: boolean;
	vapidPublicKey: string | null;
}> {
	const db = await getDb();
	if (!db) {
		return {
			notices: [],
			unread: 0,
			prefs: DEFAULT_PREFS,
			push: false,
			vapidPublicKey: vapidPublicKey(),
		};
	}
	await ensureNotificationSchema(db);
	const rows = await dbAll<{
		id: string;
		kind: string;
		title: string;
		body: string;
		href: string | null;
		created_at: string;
		read_at: string | null;
	}>(
		db,
		`SELECT id, kind, title, body, href, created_at, read_at
     FROM notifications
     WHERE email = ?
     ORDER BY created_at DESC
     LIMIT 30`,
		[email],
	);
	const unreadRow = await dbFirst<{ n: number }>(
		db,
		`SELECT COUNT(*) AS n FROM notifications WHERE email = ? AND read_at IS NULL`,
		[email],
	);
	const pushRow = await dbFirst<{ n: number }>(
		db,
		`SELECT COUNT(*) AS n FROM push_subscriptions WHERE email = ?`,
		[email],
	);
	return {
		notices: rows.map((row) => ({
			id: row.id,
			kind: (row.kind === "trend" ||
			row.kind === "near" ||
			row.kind === "forming" ||
			row.kind === "outbreak" ||
			row.kind === "reach" ||
			row.kind === "launch" ||
			row.kind === "admin"
				? row.kind
				: "admin") as NoticeKind,
			title: row.title,
			body: row.body,
			href: row.href,
			created_at: row.created_at,
			read: Boolean(row.read_at),
		})),
		unread: Number(unreadRow?.n) || 0,
		prefs: await readPrefs(db, email),
		push: (Number(pushRow?.n) || 0) > 0,
		vapidPublicKey: vapidPublicKey(),
	};
}

export async function markNoticeRead(email: string, id: string): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureNotificationSchema(db);
	await dbRun(
		db,
		`UPDATE notifications SET read_at = ? WHERE id = ? AND email = ? AND read_at IS NULL`,
		[nowIso(), id, email],
	);
}

export async function markAllNoticesRead(email: string): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureNotificationSchema(db);
	await dbRun(
		db,
		`UPDATE notifications SET read_at = ? WHERE email = ? AND read_at IS NULL`,
		[nowIso(), email],
	);
}

export async function saveNoticePrefs(
	email: string,
	prefs: NoticePrefs,
): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureNotificationSchema(db);
	const storyOn =
		prefs.near || prefs.forming || prefs.outbreak || prefs.reach ? 1 : 0;
	await dbRun(
		db,
		`INSERT INTO notification_prefs
       (email, watches, messages, near, forming, outbreak, reach, mail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       watches = excluded.watches,
       messages = excluded.messages,
       near = excluded.near,
       forming = excluded.forming,
       outbreak = excluded.outbreak,
       reach = excluded.reach,
       mail = excluded.mail`,
		[
			email,
			storyOn,
			prefs.messages ? 1 : 0,
			prefs.near ? 1 : 0,
			prefs.forming ? 1 : 0,
			prefs.outbreak ? 1 : 0,
			prefs.reach ? 1 : 0,
			prefs.mail ? 1 : 0,
		],
	);
}

export async function savePushSubscription(
	email: string,
	subscription: { endpoint: string; p256dh: string; auth: string },
): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureNotificationSchema(db);
	await dbRun(
		db,
		`INSERT INTO push_subscriptions (endpoint, email, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       email = excluded.email,
       p256dh = excluded.p256dh,
       auth = excluded.auth`,
		[
			subscription.endpoint,
			email,
			subscription.p256dh,
			subscription.auth,
			nowIso(),
		],
	);
	await saveNoticePrefs(email, await readPrefs(db, email));
}

export async function deletePushSubscription(
	email: string,
	endpoint: string,
): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureNotificationSchema(db);
	await dbRun(
		db,
		`DELETE FROM push_subscriptions WHERE email = ? AND endpoint = ?`,
		[email, endpoint],
	);
}

type StoryRow = {
	id: string;
	title: string;
	sentiment_band: string | null;
	share_code: string | null;
};

async function currentStories(
	db: HasturDb,
	ids: string[],
): Promise<
	Map<
		string,
		{ trend: NoticeTrend; band: string | null; title: string; href: string }
	>
> {
	const stories = await dbAllInChunks<StoryRow>(
		db,
		(inSql) =>
			`SELECT id, title, sentiment_band, share_code FROM narratives WHERE id IN ${inSql}`,
		ids,
	);
	const links = await dbAllInChunks<{
		narrative_id: string;
		id: string;
		engagement: number;
		occurred_at: string;
	}>(
		db,
		(inSql) =>
			`SELECT ns.narrative_id, s.id, s.engagement, s.occurred_at
       FROM narrative_signals ns
       JOIN signals s ON s.id = ns.signal_id
       WHERE ns.narrative_id IN ${inSql}`,
		ids,
	);
	const signalIds = [...new Set(links.map((row) => row.id))];
	const since = new Date(Date.now() - 72 * 3600_000).toISOString();
	const ticks = signalIds.length
		? await dbAllInChunks<{
				signal_id: string;
				engagement: number | string | null;
				observed_at: string;
			}>(
				db,
				(inSql) =>
					`SELECT signal_id, engagement, observed_at
           FROM signal_engagement_ticks
           WHERE signal_id IN ${inSql}
             AND observed_at >= ?`,
				signalIds,
				[since],
			)
		: [];
	const ticksBySignal = new Map<
		string,
		Array<{ t: number; engagement: number; signalId: string }>
	>();
	for (const row of ticks) {
		const id = String(row.signal_id);
		const list = ticksBySignal.get(id) ?? [];
		list.push({
			t: Date.parse(String(row.observed_at)),
			engagement: Number(row.engagement) || 0,
			signalId: id,
		});
		ticksBySignal.set(id, list);
	}
	const signalsByNarrative = new Map<string, typeof links>();
	for (const row of links) {
		const list = signalsByNarrative.get(row.narrative_id) ?? [];
		list.push(row);
		signalsByNarrative.set(row.narrative_id, list);
	}
	const out = new Map<
		string,
		{ trend: NoticeTrend; band: string | null; title: string; href: string }
	>();
	for (const story of stories) {
		const linked = signalsByNarrative.get(story.id) ?? [];
		const storyTicks = linked.flatMap((row) => ticksBySignal.get(row.id) ?? []);
		const { points } = buildMentionSeries(
			linked.map((row) => ({
				id: row.id,
				source: "news" as const,
				source_id: row.id,
				body: "",
				url: null,
				entities: [],
				engagement: Number(row.engagement) || 0,
				occurred_at: row.occurred_at,
			})),
			storyTicks,
		);
		out.set(story.id, {
			trend: impressionDirection(points),
			band: story.sentiment_band,
			title: story.title || "A watched story",
			href: story.share_code ? `/s/${story.share_code}` : "/pulse",
		});
	}
	return out;
}

async function writeState(
	db: HasturDb,
	narrativeId: string,
	trend: NoticeTrend,
	band: string | null,
	r0: number | null,
	xAlerted: boolean,
) {
	await dbRun(
		db,
		`INSERT INTO narrative_notice_state (narrative_id, trend, band, r0, x_alerted, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(narrative_id) DO UPDATE SET
       trend = excluded.trend,
       band = excluded.band,
       r0 = excluded.r0,
       x_alerted = excluded.x_alerted,
       updated_at = excluded.updated_at`,
		[narrativeId, trend, band, r0, xAlerted ? 1 : 0, nowIso()],
	);
}

type Draft = {
	email: string;
	kind: NoticeKind;
	title: string;
	body: string;
	href: string | null;
};

function draftAllowed(kind: NoticeKind, pref: PrefFlags | undefined): boolean {
	if (kind === "launch" || kind === "trend") return false;
	if (!pref) return true;
	if (kind === "admin") return flag(pref.messages);
	if (kind === "near") return flag(pref.near);
	if (kind === "forming") return flag(pref.forming);
	if (kind === "outbreak") return flag(pref.outbreak);
	if (kind === "reach") return flag(pref.reach);
	return false;
}

async function insertDrafts(
	db: HasturDb,
	drafts: Draft[],
): Promise<{ count: number; emails: string[] }> {
	if (!drafts.length) return { count: 0, emails: [] };
	const emails = [...new Set(drafts.map((draft) => draft.email))];
	const prefs = await dbAllInChunks<PrefFlags & { email: string }>(
		db,
		(inSql) =>
			`SELECT email, near, forming, outbreak, reach, messages
       FROM notification_prefs WHERE email IN ${inSql}`,
		emails,
	);
	const prefByEmail = new Map(
		prefs.map((row) => [row.email.toLowerCase(), row]),
	);
	const kept = drafts.filter((draft) =>
		draftAllowed(draft.kind, prefByEmail.get(draft.email.toLowerCase())),
	);
	if (!kept.length) return { count: 0, emails: [] };
	const created = nowIso();
	for (let i = 0; i < kept.length; i += 40) {
		const chunk = kept.slice(i, i + 40);
		await db.batch(
			chunk.map((draft) =>
				db
					.prepare(
						`INSERT INTO notifications (id, email, kind, title, body, href, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
					)
					.bind(
						newId(),
						draft.email,
						draft.kind,
						draft.title,
						draft.body,
						draft.href,
						created,
					),
			),
		);
	}
	const subs = await dbAllInChunks<{
		endpoint: string;
		email: string;
		p256dh: string;
		auth: string;
	}>(
		db,
		(inSql) =>
			`SELECT endpoint, email, p256dh, auth FROM push_subscriptions WHERE email IN ${inSql}`,
		[...new Set(kept.map((draft) => draft.email))],
	);
	const subsByEmail = new Map<string, typeof subs>();
	for (const sub of subs) {
		const key = sub.email.toLowerCase();
		const list = subsByEmail.get(key) ?? [];
		list.push(sub);
		subsByEmail.set(key, list);
	}
	for (const draft of kept) {
		const targets = subsByEmail.get(draft.email.toLowerCase()) ?? [];
		for (const target of targets) {
			const result = await sendWebPush(
				{ endpoint: target.endpoint, p256dh: target.p256dh, auth: target.auth },
				{ title: draft.title, body: draft.body, href: draft.href },
			);
			if (result === "gone") {
				await dbRun(db, `DELETE FROM push_subscriptions WHERE endpoint = ?`, [
					target.endpoint,
				]);
			}
		}
	}
	return {
		count: kept.length,
		emails: [...new Set(kept.map((draft) => draft.email))],
	};
}

export type WatchLane = "early" | "forming" | "outbreak";

export type WatchRow = {
	id: string;
	lane_at_watch: WatchLane;
};

function laneFromBand(band: string | null | undefined): WatchLane {
	if (band === "outbreak") return "outbreak";
	if (band === "endemic") return "forming";
	return "early";
}

function asWatchLane(value: string | null | undefined): WatchLane {
	if (value === "forming" || value === "outbreak") return value;
	return "early";
}

/** Personal watch list for a signed-in account. */
export async function listWatches(email: string): Promise<WatchRow[]> {
	const db = await getDb();
	if (!db) return [];
	await ensureNotificationSchema(db);
	const rows = await dbAll<{ narrative_id: string; lane_at_watch: string | null }>(
		db,
		`SELECT narrative_id, lane_at_watch FROM notification_watches
     WHERE email = ?
     ORDER BY created_at DESC
     LIMIT 40`,
		[email],
	);
	return rows.map((row) => ({
		id: row.narrative_id,
		lane_at_watch: asWatchLane(row.lane_at_watch),
	}));
}

/**
 * Heart / unheart one story. Lane baseline is set only when adding.
 * Returns the updated personal list.
 */
export async function toggleWatch(
	email: string,
	narrativeId: string,
	laneHint?: WatchLane,
): Promise<WatchRow[]> {
	const db = await getDb();
	if (!db) return [];
	await ensureNotificationSchema(db);
	const id = cleanWatchIds([narrativeId])[0];
	if (!id) return listWatches(email);

	const existing = await dbFirst<{ narrative_id: string }>(
		db,
		`SELECT narrative_id FROM notification_watches WHERE email = ? AND narrative_id = ?`,
		[email, id],
	);
	if (existing) {
		await dbRun(
			db,
			`DELETE FROM notification_watches WHERE email = ? AND narrative_id = ?`,
			[email, id],
		);
		return listWatches(email);
	}

	let lane = laneHint ?? "early";
	const current = await currentStories(db, [id]);
	const story = current.get(id);
	if (story) {
		lane = laneFromBand(story.band);
		const known = await dbFirst<{ narrative_id: string }>(
			db,
			`SELECT narrative_id FROM narrative_notice_state WHERE narrative_id = ?`,
			[id],
		);
		if (!known) {
			await writeState(db, id, story.trend, story.band, null, false);
		}
	}

	const count = await dbFirst<{ n: number }>(
		db,
		`SELECT COUNT(*) AS n FROM notification_watches WHERE email = ?`,
		[email],
	);
	if ((Number(count?.n) || 0) >= 40) {
		throw new Error("Watch list is full (40 stories)");
	}

	await dbRun(
		db,
		`INSERT INTO notification_watches (email, narrative_id, created_at, lane_at_watch)
     VALUES (?, ?, ?, ?)`,
		[email, id, nowIso(), lane],
	);
	return listWatches(email);
}

/**
 * One-time import from the browser cookie into the personal store.
 * Existing rows keep their lane_at_watch. Missing notice state is seeded.
 */
export async function importWatches(
	email: string,
	ids: string[],
): Promise<WatchRow[]> {
	const db = await getDb();
	if (!db) return [];
	await ensureNotificationSchema(db);
	const clean = cleanWatchIds(ids);
	if (!clean.length) return listWatches(email);

	const existing = await dbAll<{ narrative_id: string }>(
		db,
		`SELECT narrative_id FROM notification_watches WHERE email = ?`,
		[email],
	);
	const have = new Set(existing.map((row) => row.narrative_id));
	const room = Math.max(0, 40 - have.size);
	const toAdd = clean.filter((id) => !have.has(id)).slice(0, room);
	if (!toAdd.length) return listWatches(email);

	const current = await currentStories(db, toAdd);
	const known = await dbAllInChunks<{ narrative_id: string }>(
		db,
		(inSql) =>
			`SELECT narrative_id FROM narrative_notice_state WHERE narrative_id IN ${inSql}`,
		toAdd,
	);
	const knownIds = new Set(known.map((row) => row.narrative_id));

	for (const id of toAdd) {
		const story = current.get(id);
		const lane = laneFromBand(story?.band ?? null);
		await dbRun(
			db,
			`INSERT OR IGNORE INTO notification_watches
         (email, narrative_id, created_at, lane_at_watch)
       VALUES (?, ?, ?, ?)`,
			[email, id, nowIso(), lane],
		);
		if (story && !knownIds.has(id)) {
			await writeState(db, id, story.trend, story.band, null, false);
		}
	}
	return listWatches(email);
}

/** @deprecated Prefer toggleWatch / importWatches. Kept for older clients. */
export async function syncWatches(email: string, ids: string[]): Promise<void> {
	await importWatches(email, ids);
}

async function storyAudience(db: HasturDb): Promise<string[]> {
	const rows = await dbAll<{ email: string }>(
		db,
		`SELECT email FROM notification_prefs
     WHERE near = 1 OR forming = 1 OR outbreak = 1 OR reach = 1
     UNION
     SELECT s.email FROM push_subscriptions s
     LEFT JOIN notification_prefs p ON p.email = s.email
     WHERE p.email IS NULL`,
	);
	return [...new Set(rows.map((row) => row.email))];
}

/** Tail of the score cron. Narrative milestones only, each linked to its story. */
export async function deliverScoreNotices(): Promise<number> {
	const db = await getDb();
	if (!db) return 0;
	await ensureNotificationSchema(db);
	const recent = await dbAll<{
		id: string;
		title: string | null;
		share_code: string | null;
		r0: number | null;
		sentiment_band: string | null;
	}>(
		db,
		`SELECT id, title, share_code, r0, sentiment_band
     FROM narratives
     WHERE r0 IS NOT NULL
     ORDER BY updated_at DESC
     LIMIT 40`,
	);
	const loud = await dbAll<{ narrative_id: string; impressions: number }>(
		db,
		`SELECT ns.narrative_id, SUM(s.impression_count) AS impressions
     FROM narrative_signals ns
     JOIN signals s ON s.id = ns.signal_id AND s.source = 'x'
     WHERE s.impression_count IS NOT NULL
     GROUP BY ns.narrative_id
     HAVING SUM(s.impression_count) >= ?
     LIMIT 20`,
		[X_IMPRESSION_ALERT],
	);
	const moved = await dbAll<{ id: string }>(
		db,
		`SELECT n.id
     FROM narratives n
     JOIN narrative_notice_state s ON s.narrative_id = n.id
     WHERE n.r0 IS NOT NULL
       AND (
         IFNULL(s.band, '') != IFNULL(n.sentiment_band, '')
         OR (s.r0 < ? AND n.r0 >= ? AND n.r0 < 1)
       )
     ORDER BY n.updated_at DESC
     LIMIT 30`,
		[NEAR_R0, NEAR_R0],
	);
	const ids = [
		...new Set([
			...recent.map((row) => row.id),
			...loud.map((row) => row.narrative_id),
			...moved.map((row) => row.id),
		]),
	];
	if (!ids.length) return 0;
	const extra = [
		...new Set([
			...loud.map((row) => row.narrative_id),
			...moved.map((row) => row.id),
		]),
	].filter((id) => !recent.some((story) => story.id === id));
	const extraRows = extra.length
		? await dbAllInChunks<{
				id: string;
				title: string | null;
				share_code: string | null;
				r0: number | null;
				sentiment_band: string | null;
			}>(
				db,
				(inSql) =>
					`SELECT id, title, share_code, r0, sentiment_band FROM narratives WHERE id IN ${inSql}`,
				extra,
			)
		: [];
	const stories = new Map(
		[...recent, ...extraRows].map((row) => [row.id, row]),
	);
	const impressions = new Map(
		loud.map((row) => [row.narrative_id, Number(row.impressions) || 0]),
	);
	const previousRows = await dbAllInChunks<{
		narrative_id: string;
		band: string | null;
		r0: number | null;
		x_alerted: number | null;
	}>(
		db,
		(inSql) =>
			`SELECT narrative_id, band, r0, x_alerted FROM narrative_notice_state WHERE narrative_id IN ${inSql}`,
		ids,
	);
	const previous = new Map(previousRows.map((row) => [row.narrative_id, row]));
	const audience = await storyAudience(db);
	const drafts: Draft[] = [];
	for (const id of ids) {
		const story = stories.get(id);
		if (!story) continue;
		const xImpressions = impressions.get(id) ?? 0;
		const prev = previous.get(id);
		const previousState = prev
			? {
					r0: prev.r0 == null ? null : Number(prev.r0),
					band: prev.band,
					xAlerted: flag(prev.x_alerted),
				}
			: null;
		const kinds = narrativeMilestones({
			previous: previousState,
			next: {
				r0: story.r0 == null ? null : Number(story.r0),
				band: story.sentiment_band,
			},
			xImpressions,
		});
		const xAlerted =
			flag(prev?.x_alerted) || xImpressions >= X_IMPRESSION_ALERT;
		await writeState(
			db,
			id,
			"flat",
			story.sentiment_band,
			story.r0 == null ? null : Number(story.r0),
			xAlerted,
		);
		if (!kinds.length || !audience.length) continue;
		const href = story.share_code ? `/s/${story.share_code}` : "/pulse";
		const title = story.title || "A story";
		for (const kind of kinds) {
			const copy = milestoneCopy(kind, title);
			for (const email of audience) {
				drafts.push({
					email,
					kind,
					title: copy.title,
					body: copy.body,
					href,
				});
			}
		}
	}
	const inserted = await insertDrafts(db, drafts);
	return inserted.count;
}

export async function broadcastNotice(
	createdBy: string,
	title: string,
	body: string,
	alsoEmail: boolean,
): Promise<{ sent: number; emailed: number; emailError: string | null }> {
	const db = await getDb();
	if (!db) return { sent: 0, emailed: 0, emailError: null };
	await ensureNotificationSchema(db);
	const id = newId();
	await dbRun(
		db,
		`INSERT INTO admin_broadcasts (id, title, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)`,
		[id, title, body, createdBy, nowIso()],
	);
	const people = await dbAll<{ email: string }>(
		db,
		`SELECT email FROM members
     UNION
     SELECT email FROM admins`,
	);
	const drafts: Draft[] = people.map((person) => ({
		email: person.email,
		kind: "admin",
		title,
		body,
		href: "/pulse",
	}));
	const inserted = await insertDrafts(db, drafts);
	if (!alsoEmail) {
		return { sent: inserted.count, emailed: 0, emailError: null };
	}
	// Beta: email every member/admin on the broadcast list (no profile opt-in).
	const recipients = [
		...new Set(people.map((person) => person.email.trim().toLowerCase())),
	].filter(Boolean);
	if (!recipients.length) {
		return { sent: inserted.count, emailed: 0, emailError: null };
	}
	try {
		const { sendMessageEmails } = await import("#/server/resend.server");
		const emailed = await sendMessageEmails(recipients, title, body);
		return { sent: inserted.count, emailed, emailError: null };
	} catch (error) {
		return {
			sent: inserted.count,
			emailed: 0,
			emailError:
				error instanceof Error ? error.message : "Could not send the email",
		};
	}
}
