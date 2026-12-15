import {
	dbAll,
	dbAllInChunks,
	dbFirst,
	dbRun,
	getDb,
	type HasturDb,
	inClause,
	newId,
	nowIso,
	parseJsonArray,
	toJson,
} from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";
import {
	memoryClearNarratives,
	memoryListLaunches,
	memoryListNarrativesLite,
	memoryNarrativeLaunchIds,
	memoryPatchNarrativeScores,
	memorySetNarrativeLaunches,
	memoryUpsertLaunches,
	memoryUpsertNarratives,
	memoryUpsertSignals,
} from "#/data/memory";
import { mapLaunch, mapSignal } from "#/data/rows";
import type {
	Launch,
	RawLaunch,
	RawSignal,
	Signal,
} from "#/data/types";
import { pulseActiveCutoffIso } from "#/lib/pulseShelf";
import {
	sameNarrative,
	storyCopyKey,
	storyMinute,
	uniqueStories,
} from "#/lib/storyLinks";
import { enrichLaunchMetadata, preferLaunchMeta } from "#/modules/chain/enrich";
import { isStubPrice } from "#/modules/chain/prices";
import { annotateSocials, fillLaunchStories } from "#/modules/chain/tokenLore";
import {
	linkedStatus,
	matchLaunchesToNarrativeSmart,
	statusNamesNarrative,
} from "#/modules/index/match";
import {
	cacheLaunchStoryVectors,
	cacheSummaryVectors,
} from "#/modules/index/narrativeRank";
import { scoreNarrative } from "#/modules/index/score";
import { scoreActiveNarratives } from "#/modules/index/sentimentPass";
import { clusterSignals } from "#/modules/ingest/cluster";
import { extractEntities } from "#/modules/ingest/trends";

async function findStoredSignal(
	db: HasturDb,
	r: RawSignal,
): Promise<Record<string, unknown> | null> {
	const byId = await dbFirst(
		db,
		`SELECT * FROM signals WHERE source = ? AND source_id = ?`,
		[r.source, r.source_id],
	);
	if (byId) return byId;
	if (r.source !== "news" && r.source !== "sports") return null;
	const minute = storyMinute(r);
	if (!minute) return null;
	const end = new Date(new Date(minute).getTime() + 60_000).toISOString();
	const rows = await dbAll(
		db,
		`SELECT * FROM signals
     WHERE source = ? AND occurred_at >= ? AND occurred_at < ?
     LIMIT 40`,
		[r.source, minute, end],
	);
	const want = storyCopyKey(r);
	for (const row of rows) {
		if (storyCopyKey(mapSignal(row)) === want) return row;
	}
	return null;
}

export async function upsertSignals(raw: RawSignal[]): Promise<Signal[]> {
	const db = await getDb();
	const batch = uniqueStories(raw);
	if (!db) return memoryUpsertSignals(batch);
	await ensureHandleAndShareSchema(db);

	const out: Signal[] = [];
	for (const r of batch) {
		const existing = await findStoredSignal(db, r);
		const engagement = Math.round(r.engagement ?? 0);
		const impressions =
			r.impression_count == null || !Number.isFinite(r.impression_count)
				? null
				: Math.round(r.impression_count);
		if (existing) {
			let sourceId = String(existing.source_id);
			if (sourceId !== r.source_id) {
				const clash = await dbFirst(
					db,
					`SELECT id FROM signals WHERE source = ? AND source_id = ?`,
					[r.source, r.source_id],
				);
				if (!clash) sourceId = r.source_id;
			}
			await dbRun(
				db,
				`UPDATE signals SET source_id = ?, body = ?, url = ?, entities = ?, engagement = ?,
           impression_count = COALESCE(?, impression_count), occurred_at = ?
         WHERE id = ?`,
				[
					sourceId,
					r.body,
					r.url ?? null,
					toJson(r.entities ?? []),
					engagement,
					impressions,
					r.occurred_at,
					existing.id,
				],
			);
			out.push(
				mapSignal({
					...existing,
					source_id: sourceId,
					body: r.body,
					url: r.url ?? null,
					entities: toJson(r.entities ?? []),
					engagement,
					occurred_at: r.occurred_at,
				}),
			);
		} else {
			const id = newId();
			const created_at = nowIso();
			await dbRun(
				db,
				`INSERT INTO signals
          (id, source, source_id, body, url, entities, engagement, impression_count, occurred_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				[
					id,
					r.source,
					r.source_id,
					r.body,
					r.url ?? null,
					toJson(r.entities ?? []),
					engagement,
					impressions,
					r.occurred_at,
					created_at,
				],
			);
			out.push({
				id,
				source: r.source,
				source_id: r.source_id,
				body: r.body,
				url: r.url ?? null,
				entities: r.entities ?? [],
				engagement,
				occurred_at: r.occurred_at,
			});
		}
	}

	const now = nowIso();
	const nowMs = Date.now();
	const WINDOW = 5 * 60_000;
	const signalIds = out.map((s) => s.id);
	const recentBySignal = new Map<string, string>();
	if (signalIds.length) {
		const recent = await dbAllInChunks<{ id: string; signal_id: string }>(
			db,
			(inSql) =>
				`SELECT id, signal_id FROM signal_engagement_ticks
         WHERE signal_id IN ${inSql}
           AND observed_at >= ?
         ORDER BY observed_at DESC`,
			signalIds,
			[new Date(nowMs - WINDOW).toISOString()],
		);
		for (const row of recent) {
			if (!recentBySignal.has(row.signal_id)) {
				recentBySignal.set(row.signal_id, row.id);
			}
		}
	}

	for (const s of out) {
		const engagement = Math.round(s.engagement ?? 0);
		const existingId = recentBySignal.get(s.id);
		if (existingId) {
			await dbRun(
				db,
				`UPDATE signal_engagement_ticks SET engagement = ?, observed_at = ? WHERE id = ?`,
				[engagement, now, existingId],
			);
		} else {
			await dbRun(
				db,
				`INSERT INTO signal_engagement_ticks (id, signal_id, engagement, observed_at)
         VALUES (?, ?, ?, ?)`,
				[newId(), s.id, engagement, now],
			);
		}
	}

	return out;
}

function openingQuote(
	raw: RawLaunch,
): { price: number; mcap: number | null } | null {
	const price = Number(raw.price_usd);
	if (!Number.isFinite(price) || price <= 0) return null;
	if (isStubPrice(raw.address, price)) return null;
	const mcap = Number(raw.mcap_usd);
	return {
		price,
		mcap: Number.isFinite(mcap) && mcap > 0 ? mcap : null,
	};
}

export async function upsertLaunches(raw: RawLaunch[]): Promise<Launch[]> {
	const enriched = (await enrichLaunchMetadata(raw)) as RawLaunch[];
	const db = await getDb();
	if (!db) return memoryUpsertLaunches(enriched);

	const out: Launch[] = [];
	for (const r of enriched) {
		const existing = await dbFirst(
			db,
			`SELECT * FROM launches WHERE venue = ? AND address = ?`,
			[r.venue, r.address],
		);
		const quote = openingQuote(r);
		if (existing) {
			const meta = preferLaunchMeta(r, {
				name: String(existing.name ?? ""),
				symbol: String(existing.symbol ?? ""),
				address: r.address,
			});
			const needsOpen =
				quote != null &&
				(existing.first_price_usd == null ||
					Number(existing.first_price_usd) <= 0);
			await dbRun(
				db,
				needsOpen
					? `UPDATE launches
             SET name = ?, symbol = ?, uri = ?, chain = ?,
                 first_price_usd = ?, ath_usd = ?, ath_at = ?
             WHERE id = ?`
					: `UPDATE launches SET name = ?, symbol = ?, uri = ?, chain = ? WHERE id = ?`,
				needsOpen
					? [
							meta.name,
							meta.symbol,
							r.uri ?? null,
							r.chain,
							quote.price,
							quote.price,
							nowIso(),
							existing.id,
						]
					: [meta.name, meta.symbol, r.uri ?? null, r.chain, existing.id],
			);
			out.push(
				mapLaunch({
					...existing,
					name: meta.name,
					symbol: meta.symbol,
					uri: r.uri ?? null,
					chain: r.chain,
					...(needsOpen
						? {
								first_price_usd: quote.price,
								ath_usd: quote.price,
								ath_at: nowIso(),
							}
						: {}),
				}),
			);
		} else {
			const id = newId();
			const created_at = nowIso();
			const stage = r.lifecycle_stage ?? "launched";
			const openedAt = quote ? created_at : null;
			await dbRun(
				db,
				`INSERT INTO launches
          (id, venue, chain, address, name, symbol, uri, lifecycle_stage, launched_at, created_at,
           first_price_usd, ath_usd, ath_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				[
					id,
					r.venue,
					r.chain,
					r.address,
					r.name,
					r.symbol,
					r.uri ?? null,
					stage,
					r.launched_at,
					created_at,
					quote?.price ?? null,
					quote?.price ?? null,
					openedAt,
				],
			);
			out.push({
				id,
				venue: r.venue,
				chain: r.chain,
				address: r.address,
				name: r.name,
				symbol: r.symbol,
				uri: r.uri ?? null,
				description: null,
				socials: null,
				lifecycle_stage: stage,
				launched_at: r.launched_at,
				graduated_at: null,
				ath_usd: quote?.price ?? null,
				ath_at: openedAt,
				dust_at: null,
				first_price_usd: quote?.price ?? null,
				final_price_usd: null,
				final_mcap_usd: null,
				total_supply: null,
				final_fdv_usd: null,
				ath_fdv_usd: null,
				ath_fdv_at: null,
			});
		}
	}

	await persistLaunchStories(db, out);
	return out;
}

/** Read a few unchecked launches. A linked X post is preferred over a profile bio. */
async function persistLaunchStories(db: HasturDb, saved: Launch[]) {
	const pending: Launch[] = [];
	const seen = new Set<string>();
	const take = (launch: Launch) => {
		if (seen.has(launch.id)) return;
		seen.add(launch.id);
		pending.push(launch);
	};
	for (const launch of saved) {
		if (launch.socials == null) take(launch);
	}
	const extra = await dbAll(
		db,
		`SELECT * FROM launches
     WHERE socials IS NULL
        OR (socials LIKE '%/status/%' AND socials NOT LIKE '%"kind":"status"%')
     ORDER BY CASE WHEN socials IS NULL THEN 0 ELSE 1 END, launched_at DESC
     LIMIT 8`,
	);
	for (const row of extra) take(mapLaunch(row));
	if (!pending.length) return;

	const http: Launch[] = [];
	for (const launch of pending) {
		if (!launch.socials?.length) {
			http.push(launch);
			continue;
		}
		const noted = annotateSocials(launch.socials);
		const hasStatusText = noted.socials.some(
			(social) => social.kind === "status" && social.text,
		);
		if (!hasStatusText) {
			http.push(launch);
			continue;
		}
		await dbRun(
			db,
			`UPDATE launches SET description = ?, socials = ? WHERE id = ?`,
			[noted.description, toJson(noted.socials), launch.id],
		);
		const live = saved.find((item) => item.id === launch.id);
		if (live) {
			live.description = noted.description;
			live.socials = noted.socials;
		}
	}

	const stories = await fillLaunchStories(http.slice(0, 4));
	for (const launch of http.slice(0, 4)) {
		const story = stories.get(launch.address.toLowerCase());
		if (!story) continue;
		await dbRun(
			db,
			`UPDATE launches SET description = ?, socials = ? WHERE id = ?`,
			[story.description, toJson(story.socials), launch.id],
		);
		const live = saved.find((item) => item.id === launch.id);
		if (live) {
			live.description = story.description;
			live.socials = story.socials;
		}
	}
	await cacheLaunchStoryVectors();
}

/**
 * Put a coin's linked X post on the story it names, so the bridge can show it.
 * Profile bios are not posts and stay off the graph.
 */
async function attachNamedStatusPosts(
	narrativeId: string,
	input: { title: string; coinHook?: string | null; entities?: string[] },
	launches: Launch[],
) {
	const db = await getDb();
	if (!db) return;
	const raw: RawSignal[] = [];
	for (const launch of launches) {
		if (!statusNamesNarrative(launch, input)) continue;
		const status = linkedStatus(launch);
		if (!status) continue;
		raw.push({
			source: "x",
			source_id: status.id,
			body: status.text,
			url: status.url,
			entities: [
				...new Set(
					[...extractEntities(status.text), input.title.trim()].filter(Boolean),
				),
			].slice(0, 24),
			engagement: status.engagement ?? 1,
			occurred_at: status.occurredAt ?? launch.launched_at,
		});
	}
	if (!raw.length) return;
	const saved = await upsertSignals(raw);
	for (const signal of saved) {
		await dbRun(
			db,
			`INSERT OR IGNORE INTO narrative_signals (narrative_id, signal_id) VALUES (?, ?)`,
			[narrativeId, signal.id],
		);
	}
}

export async function listAllLaunches(): Promise<Launch[]> {
	const db = await getDb();
	if (!db) return memoryListLaunches();
	const launches = (await dbAll(db, `SELECT * FROM launches`)).map(mapLaunch);
	const enriched = (await enrichLaunchMetadata(launches)) as Launch[];
	const byId = new Map(launches.map((l) => [l.id, l]));
	for (const row of enriched) {
		const o = byId.get(row.id);
		if (o && (o.name !== row.name || o.symbol !== row.symbol)) {
			await dbRun(db, `UPDATE launches SET name = ?, symbol = ? WHERE id = ?`, [
				row.name,
				row.symbol,
				row.id,
			]);
		}
	}
	return enriched;
}

/**
 * The card this post already belongs on.
 * A later ingest must update that card. A new slug is a different story.
 */
async function findStoryToUpdate(
	db: HasturDb,
	title: string,
	signalIds: string[],
): Promise<{ id: string; title: string; slug: string } | null> {
	if (signalIds.length) {
		const { sql, binds } = inClause(signalIds.slice(0, 40));
		const linked = await dbAll<{ id: string; title: string; slug: string }>(
			db,
			`SELECT n.id, n.title, n.slug
       FROM narratives n
       JOIN narrative_signals ns ON ns.narrative_id = n.id
       WHERE ns.signal_id IN ${sql}
       ORDER BY n.created_at ASC`,
			binds,
		);
		const samePost = linked.find(
			(row) => row.title === title || sameNarrative(String(row.title), title),
		);
		if (samePost) return samePost;
	}
	return dbFirst(
		db,
		`SELECT id, title, slug FROM narratives
     WHERE title = ?
     ORDER BY created_at ASC
     LIMIT 1`,
		[title],
	);
}

/** Fast path for rematch during ingest — load recent launches (described and undescribed shells). */
export async function listLaunchesForMatch(): Promise<Launch[]> {
	const db = await getDb();
	if (!db) return memoryListLaunches();
	const rows = await dbAll(
		db,
		`SELECT * FROM launches
     ORDER BY launched_at DESC
     LIMIT 600`,
	);
	return rows.map(mapLaunch);
}

/**
 * Enforce 1-coin-to-1-narrative exclusivity for auto-matched (pinned = 0) links.
 * One coin must never absorb multiple narratives.
 */
async function setExclusiveUnpinnedLaunches(
	db: HasturDb,
	narrativeId: string,
	launchIds: string[],
	pinnedIds: Set<string>,
): Promise<void> {
	await dbRun(
		db,
		`DELETE FROM narrative_launches WHERE narrative_id = ? AND pinned = 0`,
		[narrativeId],
	);
	for (const launch_id of launchIds) {
		if (pinnedIds.has(launch_id)) continue;
		// If this coin is already manually pinned to another narrative, do not auto-link it here.
		const pinnedElsewhere = await dbFirst<{ launch_id: string }>(
			db,
			`SELECT launch_id FROM narrative_launches
       WHERE launch_id = ? AND narrative_id != ? AND pinned = 1
       LIMIT 1`,
			[launch_id, narrativeId],
		);
		if (pinnedElsewhere) continue;
		// Remove any existing unpinned auto-links for this coin on other narratives.
		await dbRun(
			db,
			`DELETE FROM narrative_launches
       WHERE launch_id = ? AND narrative_id != ? AND pinned = 0`,
			[launch_id, narrativeId],
		);
		await dbRun(
			db,
			`INSERT OR IGNORE INTO narrative_launches (narrative_id, launch_id, pinned)
       VALUES (?, ?, 0)`,
			[narrativeId, launch_id],
		);
	}
}

/**
 * Desk top-30: one Pulse card per ticker that already has posts.
 * Bypasses clusterSignals worthFollowing — cashtag traction is enough to
 * surface a card and link the Solana launch when we have one.
 */
export async function ensureDeskTickerNarrative(opts: {
	symbol: string;
	name: string;
	signals: Signal[];
	launchId?: string | null;
}): Promise<{ narrativeId: string | null; created: boolean }> {
	const sym = opts.symbol.replace(/^\$/, "").trim().toUpperCase();
	if (sym.length < 2 || !opts.signals.length) {
		return { narrativeId: null, created: false };
	}
	const db = await getDb();
	if (!db) return { narrativeId: null, created: false };

	const slug = `desk-${sym.toLowerCase()}`.slice(0, 72);
	const coinHook = `$${sym}`;
	const name = opts.name.trim() || sym;
	const title = `${coinHook} · ${name}`.slice(0, 96);
	const engagement = opts.signals.reduce(
		(n, s) => n + Math.max(1, Number(s.engagement) || 1),
		0,
	);
	const sources = [...new Set(opts.signals.map((s) => s.source))];
	const sourceLabel =
		sources.length === 1
			? sources[0] === "youtube"
				? "YouTube"
				: sources[0] === "x"
					? "X"
					: sources[0] === "news"
						? "News"
						: sources[0]
			: sources.join(", ");
	const thesis =
		`Desk traction: ${opts.signals.length} post${opts.signals.length === 1 ? "" : "s"} on ${sourceLabel} in 24h. Coinable hook: “${coinHook}”.`.slice(
			0,
			280,
		);
	const attention = Math.min(
		100,
		Math.round(28 + Math.log10(engagement + 10) * 16 + opts.signals.length * 4),
	);
	const recent6h = opts.signals.filter(
		(s) => Date.now() - new Date(s.occurred_at).getTime() < 6 * 3600_000,
	).length;
	const velocity = Math.min(
		100,
		Math.round(recent6h * 16 + attention / 3),
	);
	const stage =
		velocity >= 70 ? "accelerating" : velocity >= 40 ? "forming" : "early";
	const updated_at = nowIso();

	let existing = await dbFirst<{ id: string }>(
		db,
		`SELECT id FROM narratives WHERE slug = ? LIMIT 1`,
		[slug],
	);
	if (!existing) {
		existing = await dbFirst<{ id: string }>(
			db,
			`SELECT id FROM narratives
       WHERE category != 'sports'
         AND (
           LOWER(COALESCE(coin_hook, '')) = ?
           OR LOWER(title) LIKE ?
         )
       ORDER BY updated_at DESC
       LIMIT 1`,
			[coinHook.toLowerCase(), `%$${sym.toLowerCase()}%`],
		);
	}

	let narrativeId: string;
	let created = false;
	if (existing) {
		narrativeId = String(existing.id);
		await dbRun(
			db,
			`UPDATE narratives SET
        title = ?, thesis = ?, category = 'social',
        stage = CASE WHEN sentiment_band IS NULL THEN ? ELSE stage END,
        attention = ?, gap = 0, velocity = ?,
        lore_score = ?, lore_type = 'meme', coin_hook = ?, updated_at = ?
       WHERE id = ?`,
			[
				title,
				thesis,
				stage,
				attention,
				velocity,
				Math.min(100, 40 + opts.signals.length * 6),
				coinHook,
				updated_at,
				narrativeId,
			],
		);
	} else {
		narrativeId = newId();
		created = true;
		await dbRun(
			db,
			`INSERT INTO narratives
        (id, slug, title, thesis, category, stage, attention, gap, velocity,
         lore_score, lore_type, coin_hook, updated_at, created_at)
       VALUES (?, ?, ?, ?, 'social', ?, ?, 0, ?, ?, 'meme', ?, ?, ?)`,
			[
				narrativeId,
				slug,
				title,
				thesis,
				stage,
				attention,
				velocity,
				Math.min(100, 40 + opts.signals.length * 6),
				coinHook,
				updated_at,
				updated_at,
			],
		);
	}

	for (const signal of opts.signals.slice(0, 24)) {
		await dbRun(
			db,
			`INSERT OR IGNORE INTO narrative_signals (narrative_id, signal_id) VALUES (?, ?)`,
			[narrativeId, signal.id],
		);
	}

	let launchId = opts.launchId ?? null;
	if (!launchId) {
		const launch = await dbFirst<{ id: string }>(
			db,
			`SELECT id FROM launches
       WHERE LOWER(symbol) = ?
         AND (chain = 'solana' OR venue = 'pumpfun')
         AND id NOT LIKE 'demo-%'
         AND address NOT LIKE 'Demo%'
       ORDER BY CASE WHEN lifecycle_stage = 'dust' THEN 1 ELSE 0 END,
         COALESCE(final_fdv_usd, ath_fdv_usd, 0) DESC
       LIMIT 1`,
			[sym.toLowerCase()],
		);
		launchId = launch?.id ?? null;
	}
	if (launchId) {
		const pinnedRows = await dbAll<{ launch_id: string }>(
			db,
			`SELECT launch_id FROM narrative_launches WHERE narrative_id = ? AND pinned = 1`,
			[narrativeId],
		);
		await setExclusiveUnpinnedLaunches(
			db,
			narrativeId,
			[launchId],
			new Set(pinnedRows.map((r) => r.launch_id)),
		);
	}

	return { narrativeId, created };
}

export async function writeClustersFromSignals(
	signals: Signal[],
	opts?: { score?: boolean },
): Promise<{ narratives: number; linked: number }> {
	const launches = await listLaunchesForMatch();
	const drafts = clusterSignals(signals);
	const db = await getDb();

	if (!db) memoryClearNarratives();

	const payload: Array<{
		slug: string;
		title: string;
		thesis: string;
		category: (typeof drafts)[0]["category"];
		stage: ReturnType<typeof scoreNarrative>["stage"];
		attention: number;
		gap: number;
		velocity: number;
		lore_score: number;
		lore_type: string;
		coin_hook: string | null;
		signalIds: string[];
		launchIds: string[];
		entities: string[];
	}> = [];

	await cacheSummaryVectors(
		drafts.map((d) => {
			const bodies = signals
				.filter((s) => d.signalIds.includes(s.id))
				.map((s) => s.body);
			return [d.title, d.thesis ?? "", ...bodies]
				.filter((part) => part.trim().length > 0)
				.join("\n");
		}),
	);

	for (const d of drafts) {
		const bodies = signals
			.filter((s) => d.signalIds.includes(s.id))
			.map((s) => s.body);
		const matched = (
			await matchLaunchesToNarrativeSmart(launches, {
				title: d.title,
				thesis: d.thesis,
				coinHook: d.coinHook,
				entities: d.entities,
				bodies,
			})
		).map((m) => m.launch);
		const scored = scoreNarrative(d, matched);
		payload.push({
			slug: d.slug,
			title: d.title,
			thesis: d.thesis,
			category: d.category,
			stage: scored.stage,
			attention: scored.attention,
			gap: scored.gap,
			velocity: scored.velocity,
			lore_score: d.loreScore,
			lore_type: d.loreType,
			coin_hook: d.coinHook,
			signalIds: d.signalIds,
			launchIds: matched.map((m) => m.id),
			entities: d.entities,
		});
	}

	if (!db) {
		memoryUpsertNarratives(payload);
		const linked = await relinkLaunchesToNarratives();
		if (opts?.score !== false) await scoreActiveNarratives();
		return { narratives: payload.length, linked };
	}

	const bodyById = new Map(signals.map((s) => [s.id, s.body]));

	for (const p of payload) {
		let slug = p.slug;
		// The same post already filed, or the same headline under an older slug.
		let existing = await findStoryToUpdate(db, p.title, p.signalIds);
		if (existing) slug = String(existing.slug);
		if (!existing) {
			existing = await dbFirst<{ id: string; title: string; slug: string }>(
				db,
				`SELECT id, title, slug FROM narratives WHERE slug = ?`,
				[slug],
			);
			if (existing && !sameNarrative(String(existing.title), p.title)) {
				slug = `${slug}-${String(p.signalIds[0] ?? "new").slice(0, 8)}`.slice(
					0,
					72,
				);
				existing = await dbFirst<{ id: string; title: string; slug: string }>(
					db,
					`SELECT id, title, slug FROM narratives WHERE slug = ?`,
					[slug],
				);
			}
		}
		const anchorTitle = existing ? String(existing.title) : p.title;
		const matchedIds = p.signalIds.filter((id) =>
			sameNarrative(anchorTitle, bodyById.get(id) ?? ""),
		);
		const signalIds = matchedIds.length ? matchedIds : p.signalIds.slice(0, 1);
		let narrativeId: string;
		const updated_at = nowIso();
		if (existing) {
			narrativeId = String(existing.id);
			await dbRun(
				db,
				`UPDATE narratives SET
          title = ?, thesis = ?, category = ?,
          stage = CASE WHEN sentiment_band IS NULL THEN ? ELSE stage END,
          attention = ?, gap = ?, velocity = ?,
          lore_score = ?, lore_type = ?, coin_hook = ?, updated_at = ?
         WHERE id = ?`,
				[
					p.title,
					p.thesis,
					p.category,
					p.stage,
					p.attention,
					p.gap,
					p.velocity,
					p.lore_score ?? 0,
					p.lore_type ?? null,
					p.coin_hook ?? null,
					updated_at,
					narrativeId,
				],
			);
		} else {
			narrativeId = newId();
			await dbRun(
				db,
				`INSERT INTO narratives
          (id, slug, title, thesis, category, stage, attention, gap, velocity,
           lore_score, lore_type, coin_hook, updated_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				[
					narrativeId,
					slug,
					p.title,
					p.thesis,
					p.category,
					p.stage,
					p.attention,
					p.gap,
					p.velocity,
					p.lore_score ?? 0,
					p.lore_type ?? null,
					p.coin_hook ?? null,
					updated_at,
					updated_at,
				],
			);
		}

		for (const signal_id of signalIds) {
			await dbRun(
				db,
				`INSERT OR IGNORE INTO narrative_signals (narrative_id, signal_id) VALUES (?, ?)`,
				[narrativeId, signal_id],
			);
		}

		const pinnedRows = await dbAll<{ launch_id: string }>(
			db,
			`SELECT launch_id FROM narrative_launches WHERE narrative_id = ? AND pinned = 1`,
			[narrativeId],
		);
		const pinnedIds = new Set(pinnedRows.map((r) => r.launch_id));
		await setExclusiveUnpinnedLaunches(db, narrativeId, p.launchIds, pinnedIds);
		const linkedLaunches = launches.filter(
			(launch) => p.launchIds.includes(launch.id) || pinnedIds.has(launch.id),
		);
		await attachNamedStatusPosts(
			narrativeId,
			{ title: p.title, coinHook: p.coin_hook, entities: p.entities },
			linkedLaunches,
		);
	}

	// Per-draft matches already wrote narrative_launches. Skip global relink
	// here — it was timing out Workers (Gemini × every narrative) and dropping
	// agent_runs logs after signals had already saved.
	const linked = payload.reduce((n, p) => n + p.launchIds.length, 0);
	// Full sentiment walks every live narrative. That exceeds the free-plan
	// 10ms cron CPU budget, so scheduled ingest files stories and stops.
	if (opts?.score !== false) await scoreActiveNarratives();
	return { narratives: payload.length, linked };
}

/**
 * Re-link specific narratives with the current matcher.
 * Does not touch updated_at. Keeps pinned links.
 */
export async function rematchNarrativesByIds(
	narrativeIds: string[],
	opts?: { useGemini?: boolean },
): Promise<number> {
	const ids = [...new Set(narrativeIds.map((id) => id.trim()).filter(Boolean))];
	if (!ids.length) return 0;
	const { hydrateMatchContext } = await import("#/data/queries/match");
	await hydrateMatchContext();
	await cacheLaunchStoryVectors();
	const launches = await listLaunchesForMatch();
	const db = await getDb();
	if (!db) return 0;

	const marks = ids.map(() => "?").join(", ");
	const narratives = await dbAll<{
		id: string;
		title: string;
		thesis: string;
		coin_hook: string | null;
	}>(
		db,
		`SELECT id, title, thesis, coin_hook FROM narratives
     WHERE id IN (${marks}) AND category != 'sports'`,
		ids,
	);
	let linked = 0;
	for (const n of narratives) {
		const nSignals = await dbAll<{ signal_id: string }>(
			db,
			`SELECT signal_id FROM narrative_signals WHERE narrative_id = ?`,
			[n.id],
		);
		const signalIds = nSignals.map((x) => x.signal_id);
		let entities: string[] = [];
		let bodies: string[] = [];
		if (signalIds.length) {
			const signals = await dbAllInChunks<{ body: string; entities: string }>(
				db,
				(inSql) => `SELECT body, entities FROM signals WHERE id IN ${inSql}`,
				signalIds,
			);
			entities = [
				...new Set(signals.flatMap((s) => parseJsonArray(s.entities))),
			];
			bodies = signals.map((s) => s.body);
		}
		const matched = await matchLaunchesToNarrativeSmart(
			launches,
			{
				title: n.title,
				thesis: n.thesis,
				coinHook: n.coin_hook,
				entities,
				bodies,
			},
			opts?.useGemini !== undefined ? { useGemini: opts.useGemini } : undefined,
		);
		const pinnedRows = await dbAll<{ launch_id: string }>(
			db,
			`SELECT launch_id FROM narrative_launches WHERE narrative_id = ? AND pinned = 1`,
			[n.id],
		);
		const pinnedIds = new Set(pinnedRows.map((r) => r.launch_id));
		await setExclusiveUnpinnedLaunches(
			db,
			n.id,
			matched.map((m) => m.launch.id),
			pinnedIds,
		);
		const linkedLaunches = [
			...matched.map((m) => m.launch),
			...launches.filter((launch) => pinnedIds.has(launch.id)),
		];
		await attachNamedStatusPosts(
			n.id,
			{ title: n.title, coinHook: n.coin_hook, entities },
			linkedLaunches,
		);
		if (matched.length || pinnedIds.size) linked += 1;
	}
	return linked;
}

/**
 * Re-link the live shelf with the current matcher.
 * Does not touch updated_at, so a cleanup does not move stories between tabs.
 */
export async function rematchLiveNarratives(): Promise<number> {
	const db = await getDb();
	if (!db) return 0;
	const cutoff = pulseActiveCutoffIso();
	const narratives = await dbAll<{ id: string }>(
		db,
		`SELECT id FROM narratives
     WHERE category != 'sports'
       AND (
         COALESCE(created_at, updated_at) >= ?
         OR updated_at >= ?
       )
     ORDER BY updated_at DESC
     LIMIT 12`,
		[cutoff, cutoff],
	);
	return rematchNarrativesByIds(narratives.map((row) => row.id));
}

/** Rematch live stories that currently link this launch (unpinned or pinned). */
export async function rematchNarrativesForLaunch(
	launchId: string,
): Promise<number> {
	const db = await getDb();
	if (!db || !launchId.trim()) return 0;
	const rows = await dbAll<{ narrative_id: string }>(
		db,
		`SELECT DISTINCT narrative_id FROM narrative_launches WHERE launch_id = ?`,
		[launchId],
	);
	return rematchNarrativesByIds(rows.map((row) => row.narrative_id));
}

export async function relinkLaunchesToNarratives(): Promise<number> {
	const db = await getDb();
	if (!db) {
		const launches = await listLaunchesForMatch();
		let linked = 0;
		const narratives = memoryListNarrativesLite();
		for (const n of narratives) {
			const matched = await matchLaunchesToNarrativeSmart(launches, {
				title: n.title,
				thesis: n.thesis,
				coinHook: n.coin_hook,
				entities: n.entities,
				bodies: n.bodies,
			});
			const ids = matched.map((m) => m.launch.id);
			memorySetNarrativeLaunches(n.id, ids, { preservePinned: true });
			const allLinked = memoryNarrativeLaunchIds(n.id);
			const linkedLaunches = launches.filter((l) =>
				allLinked.some((x) => x.launch_id === l.id),
			);
			const scored = scoreNarrative(
				{
					slug: n.slug,
					title: n.title,
					thesis: n.thesis,
					category: "social",
					stage: "forming",
					attention: 50,
					velocity: 40,
					signalIds: [],
					entities: n.entities,
					loreScore: 50,
					loreType: "other",
					coinHook: n.coin_hook,
					loreReasons: [],
				},
				linkedLaunches,
			);
			memoryPatchNarrativeScores(n.id, { gap: scored.gap });
			if (allLinked.length) linked += 1;
		}
		return linked;
	}

	return rematchLiveNarratives();
}
