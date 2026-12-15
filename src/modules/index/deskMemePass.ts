/**
 * Keep Outbreak Desk's CoinGecko top-30 Solana memes fresh on the score cron.
 * Free tier already uses all 3 cron slots — no new trigger.
 *
 * Each pass: fetch top 30 → resolve mints → live news/Reddit/YouTube ticker
 * search → seed/link lore → rematch → rewrite snapshot.
 * X rotation lives on the posts cron (1 search / hour).
 */
import { dbAll, dbAllInChunks, getDb } from "#/data/db";
import { getOutbreakDesk } from "#/data/queries/outbreakDesk";
import type { RawLaunch, RawSignal, Signal } from "#/data/types";
import {
	fetchCoinGeckoSolanaAddress,
	fetchTopSolanaMemes,
	type CoinGeckoListedMeme,
} from "#/modules/chain/coingeckoEnrich";
import { isLikelyRealMint } from "#/modules/index/demoLaunch";
import { fetchDeskMemeSourceSignals } from "#/modules/index/deskMemeSearch";
import {
	loadDeskWindowSignals,
	signalsForTicker,
} from "#/modules/index/deskTraction";
import { evaluateLore } from "#/modules/index/lore";
import {
	ensureDeskTickerNarrative,
	rematchNarrativesByIds,
	upsertLaunches,
	upsertSignals,
	writeClustersFromSignals,
} from "#/modules/index/upsert";

export type DeskMemePassResult = {
	memes: number;
	resolved: number;
	upserted: number;
	relinked: number;
	seeded: number;
	liveFetched: number;
	liveSaved: number;
	snapshot: boolean;
};

const MEME_LIMIT = 30;
/** Coin detail calls per cron — keep the score trigger under CPU. */
const RESOLVE_PER_PASS = 8;
/** Unmatched top-30 tickers to card per score cron (all 30 when posts exist). */
const SEED_TICKER_BUDGET = 30;
/** Posts attached per ticker card. */
const SEED_SIGNALS_PER_TICKER = 24;
/** Create a Desk card once traction has at least this many 24h hits. */
const SEED_MIN_HITS = 1;

async function ingestDeskLiveSignals(
	raw: RawSignal[],
): Promise<{ saved: number; narratives: number }> {
	const safe = raw.filter((s) =>
		evaluateLore({
			title: "",
			body: s.body,
			entities: s.entities,
			engagement: s.engagement,
			source: s.source,
		}).safe,
	);
	if (!safe.length) return { saved: 0, narratives: 0 };
	const savedSignals = await upsertSignals(safe);
	if (!savedSignals.length) return { saved: 0, narratives: 0 };
	const { narratives } = await writeClustersFromSignals(savedSignals, {
		score: false,
	});
	return { saved: savedSignals.length, narratives };
}

async function symbolsAlreadyTracked(
	symbols: string[],
): Promise<Set<string>> {
	const out = new Set<string>();
	const db = await getDb();
	if (!db || !symbols.length) return out;
	const placeholders = symbols.map(() => "?").join(",");
	const rows = await dbAll<{ symbol: string }>(
		db,
		`SELECT DISTINCT LOWER(symbol) AS symbol FROM launches
     WHERE LOWER(symbol) IN (${placeholders})
       AND (chain = 'solana' OR venue = 'pumpfun')
       AND id NOT LIKE 'demo-%'`,
		symbols,
	);
	for (const row of rows) out.add(String(row.symbol).toLowerCase());
	return out;
}

async function resolveMissingAddresses(
	memes: CoinGeckoListedMeme[],
	limit: number,
): Promise<RawLaunch[]> {
	const tracked = await symbolsAlreadyTracked(
		memes.map((m) => m.symbol.toLowerCase()),
	);
	const need = memes.filter((m) => !tracked.has(m.symbol.toLowerCase()));
	const raw: RawLaunch[] = [];
	const { writeCachedCgMint } = await import(
		"#/modules/swap/deskVerifiedMints"
	);
	for (const meme of need.slice(0, limit)) {
		const address = await fetchCoinGeckoSolanaAddress(meme.id);
		if (!address || !isLikelyRealMint(address, "solana")) continue;
		await writeCachedCgMint({
			coingeckoId: meme.id,
			mint: address,
			symbol: meme.symbol,
		});
		raw.push({
			venue: "pumpfun",
			chain: "solana",
			address,
			name: meme.name.slice(0, 64),
			symbol: meme.symbol.slice(0, 16),
			uri: meme.imageUrl,
			launched_at: new Date().toISOString(),
			lifecycle_stage: "launched",
			price_usd: meme.priceUsd,
			mcap_usd: meme.marketCapUsd ?? meme.fdvUsd,
		});
	}
	return raw;
}

/** Narratives that mention these tickers in title/hook/thesis. */
async function narrativeIdsForSymbols(symbols: string[]): Promise<string[]> {
	const db = await getDb();
	if (!db || !symbols.length) return [];
	const ids = new Set<string>();
	for (const symbol of symbols.slice(0, 30)) {
		const needle = symbol.toLowerCase();
		if (needle.length < 2) continue;
		const rows = await dbAll<{ id: string }>(
			db,
			`SELECT id FROM narratives
       WHERE category != 'sports'
         AND (
           LOWER(title) LIKE ?
           OR LOWER(COALESCE(coin_hook, '')) LIKE ?
           OR LOWER(thesis) LIKE ?
         )
       ORDER BY updated_at DESC
       LIMIT 4`,
			[`%$${needle}%`, `%${needle}%`, `%$${needle}%`],
		);
		for (const row of rows) ids.add(row.id);
	}
	return [...ids];
}

/** Narratives already linked to 24h signals that mention these tickers. */
async function narrativeIdsFromSignalHits(
	memes: CoinGeckoListedMeme[],
	recent: Signal[],
): Promise<string[]> {
	const db = await getDb();
	if (!db) return [];
	const signalIds = new Set<string>();
	for (const meme of memes.slice(0, 20)) {
		for (const hit of signalsForTicker(recent, meme.symbol, meme.name).slice(
			0,
			12,
		)) {
			signalIds.add(hit.id);
		}
	}
	if (!signalIds.size) return [];
	const links = await dbAllInChunks<{ narrative_id: string }>(
		db,
		(inSql) =>
			`SELECT DISTINCT narrative_id FROM narrative_signals
       WHERE signal_id IN ${inSql}`,
		[...signalIds],
	);
	return [...new Set(links.map((l) => l.narrative_id))];
}

async function launchesLinkedForSymbols(
	symbols: string[],
): Promise<Set<string>> {
	const linked = new Set<string>();
	const db = await getDb();
	if (!db || !symbols.length) return linked;
	const placeholders = symbols.map(() => "?").join(",");
	const rows = await dbAll<{ symbol: string }>(
		db,
		`SELECT DISTINCT LOWER(l.symbol) AS symbol
     FROM launches l
     JOIN narrative_launches nl ON nl.launch_id = l.id
     WHERE LOWER(l.symbol) IN (${placeholders})
       AND (l.chain = 'solana' OR l.venue = 'pumpfun')`,
		symbols,
	);
	for (const row of rows) linked.add(String(row.symbol).toLowerCase());
	return linked;
}

/**
 * Seed Desk lore cards from Pulse signals already ingested in the last 24h.
 * One narrative per unmatched top-30 ticker that has posts — does not use the
 * cluster worthFollowing gate (that was dropping most cashtag traction).
 */
async function seedDeskMemeLore(
	memes: CoinGeckoListedMeme[],
	recent: Signal[],
): Promise<{ seeded: number; narrativeIds: string[] }> {
	const linkedSyms = await launchesLinkedForSymbols(
		memes.map((m) => m.symbol.toLowerCase()),
	);
	const fromSignals = await narrativeIdsFromSignalHits(memes, recent);
	const ids = new Set(fromSignals);

	let seeded = 0;
	let tickersUsed = 0;
	for (const meme of memes) {
		if (tickersUsed >= SEED_TICKER_BUDGET) break;
		if (linkedSyms.has(meme.symbol.toLowerCase())) continue;
		const hits = signalsForTicker(recent, meme.symbol, meme.name)
			.filter((s) =>
				evaluateLore({
					title: "",
					body: s.body,
					entities: s.entities,
					engagement: s.engagement,
					source: s.source,
				}).safe,
			)
			.slice(0, SEED_SIGNALS_PER_TICKER);
		if (hits.length < SEED_MIN_HITS) continue;
		tickersUsed += 1;
		try {
			const result = await ensureDeskTickerNarrative({
				symbol: meme.symbol,
				name: meme.name,
				signals: hits,
			});
			if (result.narrativeId) {
				ids.add(result.narrativeId);
				seeded += 1;
			}
		} catch (error) {
			console.error(
				`[desk-meme] seed card failed $${meme.symbol}`,
				error,
			);
		}
	}

	const fromTitles = await narrativeIdsForSymbols(
		memes.slice(0, 30).map((m) => m.symbol.toLowerCase()),
	);
	for (const id of fromTitles) ids.add(id);
	return { seeded, narrativeIds: [...ids] };
}

/**
 * Cron-friendly Desk refresh. Safe to call from the existing score trigger.
 */
export async function runDeskMemePass(opts?: {
	resolveLimit?: number;
}): Promise<DeskMemePassResult> {
	const resolveLimit = opts?.resolveLimit ?? RESOLVE_PER_PASS;
	try {
		const memes = (await fetchTopSolanaMemes(MEME_LIMIT)).slice(0, MEME_LIMIT);
		if (!memes.length) {
			return {
				memes: 0,
				resolved: 0,
				upserted: 0,
				relinked: 0,
				seeded: 0,
				liveFetched: 0,
				liveSaved: 0,
				snapshot: false,
			};
		}

		const raw = await resolveMissingAddresses(memes, resolveLimit);
		const saved = raw.length ? await upsertLaunches(raw) : [];

		// Live news / Reddit / YouTube for a rotating slice of the top 30.
		const live = await fetchDeskMemeSourceSignals(
			memes.map((m) => ({ symbol: m.symbol, name: m.name })),
		).catch((err) => {
			console.error("[desk-meme] live search failed", err);
			return {
				signals: [],
				news: 0,
				reddit: 0,
				youtube: 0,
				tickers: [] as string[],
			};
		});
		const liveIngest = live.signals.length
			? await ingestDeskLiveSignals(live.signals).catch((err) => {
					console.error("[desk-meme] live ingest failed", err);
					return { saved: 0, narratives: 0 };
				})
			: { saved: 0, narratives: 0 };

		const recent = await loadDeskWindowSignals();
		const seed = await seedDeskMemeLore(memes, recent);

		const symbols = [
			...new Set([
				...saved.map((l) => l.symbol.toLowerCase()),
				...memes.map((m) => m.symbol.toLowerCase()),
			]),
		];
		const fromTitles = await narrativeIdsForSymbols(symbols);
		const narrativeIds = [
			...new Set([...seed.narrativeIds, ...fromTitles]),
		];
		const relinked = narrativeIds.length
			? await rematchNarrativesByIds(narrativeIds).catch((err) => {
					console.error("[desk-meme] rematch failed", err);
					return 0;
				})
			: 0;

		await getOutbreakDesk({ forceRefresh: true });

		console.info(
			`[desk-meme] memes=${memes.length} resolved=${raw.length} upserted=${saved.length} live=${live.signals.length}/${liveIngest.saved} seeded=${seed.seeded} relinked=${relinked}`,
		);
		return {
			memes: memes.length,
			resolved: raw.length,
			upserted: saved.length,
			relinked,
			seeded: seed.seeded + liveIngest.narratives,
			liveFetched: live.signals.length,
			liveSaved: liveIngest.saved,
			snapshot: true,
		};
	} catch (error) {
		console.error(
			"[desk-meme] pass failed",
			error instanceof Error ? error.message : error,
		);
		return {
			memes: 0,
			resolved: 0,
			upserted: 0,
			relinked: 0,
			seeded: 0,
			liveFetched: 0,
			liveSaved: 0,
			snapshot: false,
		};
	}
}
