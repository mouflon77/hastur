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
	asTrend,
	cleanWatchIds,
	type InboxNotice,
	launchCopy,
	type NoticeKind,
	type NoticePrefs,
	type NoticeTrend,
	noticeKinds,
	outbreakCopy,
	trendCopy,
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
}

const DEFAULT_PREFS: NoticePrefs = {
	watches: true,
	launches: true,
	messages: true,
};

function flag(value: unknown): boolean {
	return value === true || value === 1 || value === "1";
}

async function readPrefs(db: HasturDb, email: string): Promise<NoticePrefs> {
	const row = await dbFirst<{
		watches: number;
		launches: number;
		messages: number;
	}>(
		db,
		`SELECT watches, launches, messages FROM notification_prefs WHERE email = ?`,
		[email],
	);
	if (!row) return DEFAULT_PREFS;
	return {
		watches: flag(row.watches),
		launches: flag(row.launches),
		messages: flag(row.messages),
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
			row.kind === "outbreak" ||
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
	await dbRun(
		db,
		`INSERT INTO notification_prefs (email, watches, launches, messages)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       watches = excluded.watches,
       launches = excluded.launches,
       messages = excluded.messages`,
		[
			email,
			prefs.watches ? 1 : 0,
			prefs.launches ? 1 : 0,
			prefs.messages ? 1 : 0,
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
) {
	await dbRun(
		db,
		`INSERT INTO narrative_notice_state (narrative_id, trend, band, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(narrative_id) DO UPDATE SET
       trend = excluded.trend,
       band = excluded.band,
       updated_at = excluded.updated_at`,
		[narrativeId, trend, band, nowIso()],
	);
}

type Draft = {
	email: string;
	kind: NoticeKind;
	title: string;
	body: string;
	href: string | null;
};

function draftAllowed(
	kind: NoticeKind,
	pref: { watches: number; launches: number; messages: number } | undefined,
): boolean {
	if (!pref) return true;
	if (kind === "launch") return flag(pref.launches);
	if (kind === "admin") return flag(pref.messages);
	return flag(pref.watches);
}

async function insertDrafts(db: HasturDb, drafts: Draft[]): Promise<number> {
	if (!drafts.length) return 0;
	const emails = [...new Set(drafts.map((draft) => draft.email))];
	const prefs = await dbAllInChunks<{
		email: string;
		watches: number;
		launches: number;
		messages: number;
	}>(
		db,
		(inSql) =>
			`SELECT email, watches, launches, messages FROM notification_prefs WHERE email IN ${inSql}`,
		emails,
	);
	const prefByEmail = new Map(
		prefs.map((row) => [row.email.toLowerCase(), row]),
	);
	const kept = drafts.filter((draft) =>
		draftAllowed(draft.kind, prefByEmail.get(draft.email.toLowerCase())),
	);
	if (!kept.length) return 0;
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
	return kept.length;
}

/** Seed current direction so a new watch is not announced as a change. */
export async function syncWatches(email: string, ids: string[]): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureNotificationSchema(db);
	const clean = cleanWatchIds(ids);
	await dbRun(db, `DELETE FROM notification_watches WHERE email = ?`, [email]);
	for (const id of clean) {
		await dbRun(
			db,
			`INSERT OR IGNORE INTO notification_watches (email, narrative_id, created_at) VALUES (?, ?, ?)`,
			[email, id, nowIso()],
		);
	}
	if (!clean.length) return;
	const known = await dbAllInChunks<{ narrative_id: string }>(
		db,
		(inSql) =>
			`SELECT narrative_id FROM narrative_notice_state WHERE narrative_id IN ${inSql}`,
		clean,
	);
	const knownIds = new Set(known.map((row) => row.narrative_id));
	const missing = clean.filter((id) => !knownIds.has(id));
	if (!missing.length) return;
	const current = await currentStories(db, missing);
	for (const id of missing) {
		const story = current.get(id);
		if (!story) continue;
		await writeState(db, id, story.trend, story.band);
	}
}

/** Tail of the score cron. Watched stories only. */
export async function deliverScoreNotices(): Promise<number> {
	const db = await getDb();
	if (!db) return 0;
	await ensureNotificationSchema(db);
	const watched = await dbAll<{ narrative_id: string }>(
		db,
		`SELECT w.narrative_id
     FROM notification_watches w
     LEFT JOIN narrative_notice_state s ON s.narrative_id = w.narrative_id
     GROUP BY w.narrative_id
     ORDER BY MIN(COALESCE(s.updated_at, '')) ASC
     LIMIT 80`,
	);
	const ids = watched.map((row) => row.narrative_id);
	if (!ids.length) return 0;
	const previousRows = await dbAllInChunks<{
		narrative_id: string;
		trend: string;
		band: string | null;
	}>(
		db,
		(inSql) =>
			`SELECT narrative_id, trend, band FROM narrative_notice_state WHERE narrative_id IN ${inSql}`,
		ids,
	);
	const previous = new Map(previousRows.map((row) => [row.narrative_id, row]));
	const current = await currentStories(db, ids);
	const drafts: Draft[] = [];
	for (const id of ids) {
		const next = current.get(id);
		if (!next) continue;
		const prev = previous.get(id);
		const kinds = noticeKinds({
			previous: prev ? { trend: asTrend(prev.trend), band: prev.band } : null,
			next: { trend: next.trend, band: next.band },
		});
		await writeState(db, id, next.trend, next.band);
		if (!kinds.length) continue;
		const watchers = await dbAll<{ email: string }>(
			db,
			`SELECT email FROM notification_watches WHERE narrative_id = ?`,
			[id],
		);
		for (const kind of kinds) {
			const copy =
				kind === "outbreak"
					? outbreakCopy(next.title)
					: trendCopy(next.title, next.trend);
			for (const watcher of watchers) {
				drafts.push({
					email: watcher.email,
					kind,
					title: copy.title,
					body: copy.body,
					href: next.href,
				});
			}
		}
	}
	await insertDrafts(db, drafts);
	return drafts.length;
}

/** Tail of the coin cron. The first run only records launches already on the rail. */
export async function deliverLaunchNotices(): Promise<number> {
	const db = await getDb();
	if (!db) return 0;
	await ensureNotificationSchema(db);
	const seen = await dbFirst<{ n: number }>(
		db,
		`SELECT COUNT(*) AS n FROM launch_notices`,
	);
	if (!seen || Number(seen.n) === 0) {
		await dbRun(
			db,
			`INSERT INTO launch_notices (launch_id, noticed_at)
       SELECT id, ? FROM launches`,
			[nowIso()],
		);
		return 0;
	}
	const fresh = await dbAll<{
		id: string;
		symbol: string | null;
		name: string | null;
	}>(
		db,
		`SELECT id, symbol, name FROM launches
     WHERE id NOT IN (SELECT launch_id FROM launch_notices)
     ORDER BY launched_at DESC
     LIMIT 20`,
	);
	if (!fresh.length) return 0;
	const noticedAt = nowIso();
	for (const launch of fresh) {
		await dbRun(
			db,
			`INSERT OR IGNORE INTO launch_notices (launch_id, noticed_at) VALUES (?, ?)`,
			[launch.id, noticedAt],
		);
	}
	const names = fresh.map(
		(launch) => launch.symbol || launch.name || "A token",
	);
	const copy = launchCopy(names);
	const people = await dbAll<{ email: string }>(
		db,
		`SELECT email FROM notification_prefs WHERE launches = 1`,
	);
	const drafts: Draft[] = people.map((person) => ({
		email: person.email,
		kind: "launch",
		title: copy.title,
		body: copy.body,
		href: "/pulse",
	}));
	await insertDrafts(db, drafts);
	return drafts.length;
}

export async function broadcastNotice(
	createdBy: string,
	title: string,
	body: string,
): Promise<number> {
	const db = await getDb();
	if (!db) return 0;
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
	await insertDrafts(db, drafts);
	return drafts.length;
}
