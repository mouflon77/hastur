import { dbAll, dbAllInChunks, dbFirst, dbRun, getDb, nowIso } from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";
import { memoryListPulse } from "#/data/memory";
import {
	hydrateNarrativeCards,
	stampShareCodes,
} from "#/data/queries/pulse";
import { mapLaunch, mapNarrative } from "#/data/rows";
import type { Launch, NarrativeCard } from "#/data/types";
import {
	emptyTraction,
	type OutbreakDeskCoin,
	type OutbreakDeskMeme,
	type OutbreakDeskResponse,
	type OutbreakDeskRow,
} from "#/lib/outbreakDesk";
import {
	fetchCoinGeckoOhlcv,
	fetchCoinGeckoTokenInfo,
	fetchCoinGeckoTopHolders,
	fetchCoinGeckoTopPoolAddresses,
	fetchTopSolanaMemes,
	type CoinGeckoListedMeme,
} from "#/modules/chain/coingeckoEnrich";
import { enrichMemesWithCgSolanaMints } from "#/modules/swap/deskVerifiedMints";
import { fetchCoinGeckoTokenPrices } from "#/modules/chain/coingecko";
import { launchDisplayName } from "#/modules/chain/enrich";
import {
	fetchDexTokenPrices,
	type PriceTick,
} from "#/modules/chain/prices";
import { isDemoLaunch } from "#/modules/index/demoLaunch";
import {
	buildMemeTraction,
	loadDeskWindowSignals,
} from "#/modules/index/deskTraction";

const DESK_LIMIT = 12;
const MEME_LIMIT = 30;
const OHLCV_CANDLES = 24;
/** Parallel OHLCV hammered CoinGecko and blanked mid-board rows. */
const OHLCV_CONCURRENCY = 2;
/** Reuse cached D1 snapshot for 3 minutes. */
const SNAPSHOT_TTL_MS = 3 * 60_000;
const SNAPSHOT_ID = "outbreak_desk";

function withoutRetiredSources(n: NarrativeCard): boolean {
	if (n.category === "sports") return false;
	if (n.sources.includes("tiktok")) return false;
	if (n.sources.includes("sports") && n.sources.every((s) => s === "sports")) {
		return false;
	}
	return true;
}

function isOutbreak(card: NarrativeCard): boolean {
	return card.sentiment_band === "outbreak" || (card.r0 ?? 0) > 2;
}

function isSolanaLaunch(launch: Launch): boolean {
	return (
		!isDemoLaunch(launch) &&
		(launch.chain === "solana" || launch.venue === "pumpfun")
	);
}

function coinFdv(coin: OutbreakDeskCoin): number {
	if (coin.fdvUsd != null && coin.fdvUsd > 0) return coin.fdvUsd;
	if (coin.reserveUsd != null && coin.reserveUsd > 0) return coin.reserveUsd;
	return 0;
}

function buildRows(
	outbreaks: NarrativeCard[],
	priceByLaunchId: Map<string, PriceTick>,
): OutbreakDeskRow[] {
	const rows: OutbreakDeskRow[] = [];
	for (const narrative of outbreaks) {
		const coins: OutbreakDeskCoin[] = [];
		for (const launch of narrative.launches.filter(isSolanaLaunch)) {
			const tick = priceByLaunchId.get(launch.id);
			coins.push({
				launchId: launch.id,
				address: launch.address,
				symbol: launch.symbol || "?",
				name: launchDisplayName(launch).title || launch.symbol,
				venue: launch.venue,
				chain: launch.chain,
				lifecycleStage: launch.lifecycle_stage,
				priceUsd: tick?.price_usd ?? launch.first_price_usd,
				fdvUsd:
					tick?.mcap_usd ??
					launch.final_fdv_usd ??
					launch.ath_fdv_usd,
				reserveUsd: tick?.reserve_usd ?? null,
				priceChange24h: tick?.price_change_24h ?? null,
				holdersCount: null,
				top10Share: null,
				mintAuthorityLive: null,
				freezeAuthorityLive: null,
				gtScore: null,
				imageUrl: null,
				holders: [],
				candles: [],
			});
		}
		if (!coins.length) continue;
		rows.push({
			narrative,
			r0: Number(narrative.r0_peak ?? narrative.r0 ?? 0),
			coins,
			marketFdvUsd: coins.reduce((sum, c) => sum + coinFdv(c), 0),
			marketShare: 0,
		});
	}

	const total = rows.reduce((sum, row) => sum + row.marketFdvUsd, 0);
	for (const row of rows) {
		row.marketShare = total > 0 ? row.marketFdvUsd / total : 0;
	}
	rows.sort(
		(a, b) =>
			b.marketFdvUsd - a.marketFdvUsd ||
			b.r0 - a.r0 ||
			b.narrative.updated_at.localeCompare(a.narrative.updated_at),
	);
	return rows;
}

function mergeTick(
	primary: PriceTick | undefined,
	fallback: PriceTick | undefined,
): PriceTick | undefined {
	if (!primary) return fallback;
	if (!fallback) return primary;
	return {
		price_usd: primary.price_usd || fallback.price_usd,
		mcap_usd: primary.mcap_usd ?? fallback.mcap_usd ?? null,
		reserve_usd: primary.reserve_usd ?? fallback.reserve_usd ?? null,
		price_change_24h:
			primary.price_change_24h ?? fallback.price_change_24h ?? null,
	};
}

function deskLeads(rows: OutbreakDeskRow[]): OutbreakDeskCoin[] {
	return rows
		.map((row) => row.coins[0])
		.filter((coin): coin is OutbreakDeskCoin => Boolean(coin));
}

function recomputeShares(rows: OutbreakDeskRow[]): void {
	for (const row of rows) {
		row.marketFdvUsd = row.coins.reduce((sum, c) => sum + coinFdv(c), 0);
	}
	const total = rows.reduce((sum, row) => sum + row.marketFdvUsd, 0);
	for (const row of rows) {
		row.marketShare = total > 0 ? row.marketFdvUsd / total : 0;
	}
}

async function mapLimited<T>(
	items: T[],
	concurrency: number,
	fn: (item: T) => Promise<void>,
): Promise<void> {
	let cursor = 0;
	async function worker() {
		while (cursor < items.length) {
			const index = cursor;
			cursor += 1;
			await fn(items[index]!);
		}
	}
	const workers = Math.min(Math.max(concurrency, 1), items.length || 1);
	await Promise.all(Array.from({ length: workers }, () => worker()));
}

/** Liquidity / 24h / FDV for leads the batch price call left blank. */
async function fillLeadMarketGaps(rows: OutbreakDeskRow[]): Promise<void> {
	const gaps = deskLeads(rows).filter(
		(coin) =>
			coin.reserveUsd == null ||
			coin.priceChange24h == null ||
			coin.fdvUsd == null,
	);
	for (const coin of gaps) {
		try {
			const info = await fetchCoinGeckoTokenInfo(coin.address);
			if (!info) continue;
			coin.reserveUsd = coin.reserveUsd ?? info.reserveUsd;
			coin.priceChange24h = coin.priceChange24h ?? info.priceChange24h;
			coin.fdvUsd = coin.fdvUsd ?? info.fdvUsd;
			coin.priceUsd = coin.priceUsd ?? info.priceUsd;
			coin.imageUrl = coin.imageUrl ?? info.imageUrl;
			coin.holdersCount = coin.holdersCount ?? info.holdersCount;
			coin.top10Share = coin.top10Share ?? info.top10Share;
			coin.gtScore = coin.gtScore ?? info.gtScore;
			if (info.mintAuthority != null) {
				coin.mintAuthorityLive =
					info.mintAuthority.length > 0 &&
					info.mintAuthority.toLowerCase() !== "null";
			}
			if (info.freezeAuthority != null) {
				coin.freezeAuthorityLive =
					info.freezeAuthority.length > 0 &&
					info.freezeAuthority.toLowerCase() !== "null";
			}
		} catch (error) {
			console.warn(
				"[desk] token info gap fill failed",
				coin.symbol,
				error instanceof Error ? error.message : error,
			);
		}
	}
	recomputeShares(rows);
}

async function attachLeadSparklines(
	rows: OutbreakDeskRow[],
	opts?: { maxLeads?: number; poolFallback?: boolean },
): Promise<void> {
	const maxLeads = opts?.maxLeads ?? 12;
	const poolFallback = opts?.poolFallback ?? true;
	const leads = deskLeads(rows).slice(0, maxLeads);
	// Low concurrency + pool fallback: all-parallel blanked mid-board rows.
	await mapLimited(leads, OHLCV_CONCURRENCY, async (coin) => {
		try {
			coin.candles = await fetchCoinGeckoOhlcv(coin.address, {
				limit: OHLCV_CANDLES,
				poolFallback,
			});
		} catch (error) {
			console.warn(
				"[desk] ohlcv failed",
				coin.symbol,
				error instanceof Error ? error.message : error,
			);
		}
	});
}

/** CoinGecko top holders for each Outbreak lead (Holders + coins expand). */
async function attachLeadHolders(
	rows: OutbreakDeskRow[],
	opts?: { maxLeads?: number; matchPools?: boolean },
): Promise<void> {
	const maxLeads = opts?.maxLeads ?? 12;
	const matchPools = opts?.matchPools !== false;
	const leads = deskLeads(rows).slice(0, maxLeads);
	await mapLimited(leads, OHLCV_CONCURRENCY, async (coin) => {
		try {
			const poolAddresses = matchPools
				? await fetchCoinGeckoTopPoolAddresses(coin.address, 5).catch(
						() => [] as string[],
					)
				: [];
			const holders = await fetchCoinGeckoTopHolders(coin.address, 15, {
				poolAddresses,
			});
			coin.holders = holders;
			// Wallet concentration only — LP vaults are shown separately in the pie.
			const walletShare = holders
				.filter((h) => h.kind !== "lp")
				.slice(0, 10)
				.reduce((sum, h) => sum + h.percentage, 0);
			if (holders.length) {
				coin.top10Share = walletShare;
			}
		} catch (error) {
			console.warn(
				"[desk] holders failed",
				coin.symbol,
				error instanceof Error ? error.message : error,
			);
		}
	});
}

async function listOutbreakCards(): Promise<NarrativeCard[]> {
	const db = await getDb();
	if (!db) {
		return memoryListPulse()
			.filter(withoutRetiredSources)
			.filter(isOutbreak)
			.filter((card) => card.launches.some(isSolanaLaunch))
			.sort(
				(a, b) =>
					(b.r0_peak ?? b.r0 ?? 0) - (a.r0_peak ?? a.r0 ?? 0) ||
					b.updated_at.localeCompare(a.updated_at),
			)
			.slice(0, DESK_LIMIT);
	}

	await ensureHandleAndShareSchema(db);
	const rows = await dbAll(
		db,
		`SELECT n.*
     FROM narratives n
     WHERE (n.sentiment_band = 'outbreak' OR COALESCE(n.r0_peak, n.r0, 0) > 2)
       AND n.id IN (
         SELECT nl.narrative_id
         FROM narrative_launches nl
         JOIN launches l ON l.id = nl.launch_id
         WHERE (l.chain = 'solana' OR l.venue = 'pumpfun')
           AND l.id NOT LIKE 'demo-%'
           AND l.address NOT LIKE 'Demo%'
       )
     ORDER BY COALESCE(n.r0_peak, n.r0, 0) DESC, n.updated_at DESC
     LIMIT ?`,
		[DESK_LIMIT],
	);
	const mapped = rows.map(mapNarrative);
	// Do not score here — scoring burns Worker CPU and caused Cloudflare busy.
	await stampShareCodes(mapped);
	const cards = await hydrateNarrativeCards(mapped);
	return cards.filter(withoutRetiredSources).filter(isOutbreak);
}

function preferLaunch(a: Launch, b: Launch): Launch {
	const aLive = a.lifecycle_stage !== "dust";
	const bLive = b.lifecycle_stage !== "dust";
	if (aLive !== bLive) return aLive ? a : b;
	const aFdv = a.final_fdv_usd ?? a.ath_fdv_usd ?? 0;
	const bFdv = b.final_fdv_usd ?? b.ath_fdv_usd ?? 0;
	return bFdv > aFdv ? b : a;
}

async function matchMemesToNarratives(
	memes: CoinGeckoListedMeme[],
): Promise<OutbreakDeskMeme[]> {
	const db = await getDb();
	const symbols = [
		...new Set(memes.map((m) => m.symbol.toLowerCase()).filter(Boolean)),
	];
	const mintAddrs = [
		...new Set(
			memes
				.map((m) => m.solanaAddress?.toLowerCase())
				.filter((a): a is string => Boolean(a)),
		),
	];

	let launches: Launch[] = [];
	const narrativeByLaunch = new Map<string, NarrativeCard[]>();
	const windowSignals = await loadDeskWindowSignals();

	if (!db) {
		const all = memoryListPulse().filter(withoutRetiredSources);
		for (const card of all) {
			for (const launch of card.launches.filter(isSolanaLaunch)) {
				const bySym = symbols.includes(launch.symbol.toLowerCase());
				const byMint = mintAddrs.includes(launch.address.toLowerCase());
				if (!bySym && !byMint) continue;
				launches.push(launch);
				const list = narrativeByLaunch.get(launch.id) ?? [];
				list.push(card);
				narrativeByLaunch.set(launch.id, list);
			}
		}
	} else if (symbols.length || mintAddrs.length) {
		const clauses: string[] = [];
		const params: string[] = [];
		if (symbols.length) {
			clauses.push(
				`LOWER(symbol) IN (${symbols.map(() => "?").join(",")})`,
			);
			params.push(...symbols);
		}
		if (mintAddrs.length) {
			clauses.push(
				`LOWER(address) IN (${mintAddrs.map(() => "?").join(",")})`,
			);
			params.push(...mintAddrs);
		}
		const launchRows = await dbAll(
			db,
			`SELECT * FROM launches
       WHERE (${clauses.join(" OR ")})
         AND (chain = 'solana' OR venue = 'pumpfun')
         AND id NOT LIKE 'demo-%'
         AND address NOT LIKE 'Demo%'
       LIMIT 120`,
			params,
		);
		launches = launchRows.map(mapLaunch);
		const launchIds = launches.map((l) => l.id);
		if (launchIds.length) {
			const links = await dbAllInChunks<{
				launch_id: string;
				narrative_id: string;
			}>(
				db,
				(inSql) =>
					`SELECT launch_id, narrative_id FROM narrative_launches
           WHERE launch_id IN ${inSql}`,
				launchIds,
			);
			const narrativeIds = [...new Set(links.map((l) => l.narrative_id))];
			if (narrativeIds.length) {
				const narrRows = await dbAllInChunks(
					db,
					(inSql) => `SELECT * FROM narratives WHERE id IN ${inSql}`,
					narrativeIds,
				);
				const cards = await hydrateNarrativeCards(
					narrRows.map(mapNarrative),
				);
				const byId = new Map(cards.map((c) => [c.id, c]));
				for (const link of links) {
					const card = byId.get(link.narrative_id);
					if (!card) continue;
					const list = narrativeByLaunch.get(link.launch_id) ?? [];
					list.push(card);
					narrativeByLaunch.set(link.launch_id, list);
				}
			}
		}
	}

	const bySymbol = new Map<string, Launch>();
	const byMint = new Map<string, Launch>();
	for (const launch of launches) {
		const sym = launch.symbol.toLowerCase();
		const mint = launch.address.toLowerCase();
		const prevSym = bySymbol.get(sym);
		bySymbol.set(sym, prevSym ? preferLaunch(prevSym, launch) : launch);
		const prevMint = byMint.get(mint);
		byMint.set(mint, prevMint ? preferLaunch(prevMint, launch) : launch);
	}

	/** Desk-seeded cards (`desk-$sym` / `$SYM` hook) even before launch link. */
	const narrativeBySymbol = new Map<string, NarrativeCard>();
	if (db && symbols.length) {
		const hookParams = symbols.flatMap((s) => [
			`desk-${s}`,
			`$${s}`,
		]);
		const hookClauses = symbols
			.map(() => `(slug = ? OR LOWER(COALESCE(coin_hook, '')) = ?)`)
			.join(" OR ");
		const hookRows = await dbAll(
			db,
			`SELECT * FROM narratives
       WHERE category != 'sports' AND (${hookClauses})
       ORDER BY updated_at DESC
       LIMIT 60`,
			hookParams,
		);
		if (hookRows.length) {
			const hookCards = await hydrateNarrativeCards(
				hookRows.map(mapNarrative),
			);
			for (const card of hookCards) {
				const fromSlug = card.slug?.match(/^desk-([a-z0-9]+)/i)?.[1];
				const fromHook = (card.coin_hook ?? "")
					.replace(/^\$/, "")
					.trim()
					.toLowerCase();
				const key = (fromSlug ?? fromHook).toLowerCase();
				if (!key || narrativeBySymbol.has(key)) continue;
				narrativeBySymbol.set(key, card);
			}
		}
	}

	function pickNarrative(launchId: string): NarrativeCard | null {
		const list = narrativeByLaunch.get(launchId) ?? [];
		if (!list.length) return null;
		const outbreaks = list.filter(isOutbreak);
		const pool = outbreaks.length ? outbreaks : list;
		return [...pool].sort(
			(a, b) =>
				(b.r0_peak ?? b.r0 ?? 0) - (a.r0_peak ?? a.r0 ?? 0) ||
				b.updated_at.localeCompare(a.updated_at),
		)[0]!;
	}

	const healLinks: Array<{ narrativeId: string; launchId: string }> = [];

	const matched = memes.map((meme) => {
		// Trade mint is CoinGecko platforms.solana only — never a symbol-matched pump clone.
		const cgMint = (meme.solanaAddress ?? "").trim() || null;
		const mintKey = cgMint?.toLowerCase() ?? null;
		const launchByMint = mintKey ? byMint.get(mintKey) ?? null : null;
		const launchBySymbol = bySymbol.get(meme.symbol.toLowerCase()) ?? null;
		// Prefer the launch that is the verified CG mint; otherwise lore-only symbol match.
		const launch =
			launchByMint ??
			(launchBySymbol &&
			cgMint &&
			launchBySymbol.address.toLowerCase() === cgMint.toLowerCase()
				? launchBySymbol
				: null);
		const loreLaunch = launch ?? launchBySymbol;
		const linked = loreLaunch ? pickNarrative(loreLaunch.id) : null;
		const byHook = narrativeBySymbol.get(meme.symbol.toLowerCase()) ?? null;
		const narrative = linked ?? byHook;
		if (launchByMint && byHook && !linked) {
			healLinks.push({ narrativeId: byHook.id, launchId: launchByMint.id });
		}
		const traction = buildMemeTraction({
			signals: windowSignals,
			symbol: meme.symbol,
			name: meme.name,
			narrative,
		});
		return {
			rank: meme.rank,
			coingeckoId: meme.id,
			symbol: meme.symbol,
			name: meme.name,
			imageUrl: meme.imageUrl,
			priceUsd: meme.priceUsd,
			marketCapUsd: meme.marketCapUsd,
			fdvUsd: meme.fdvUsd,
			volume24hUsd: meme.volume24hUsd,
			priceChange24h: meme.priceChange24h,
			solanaAddress: cgMint,
			launchId: launchByMint?.id ?? null,
			narrative,
			narrativeR0: narrative
				? Number(narrative.r0_peak ?? narrative.r0 ?? 0)
				: null,
			narrativeIsOutbreak: narrative ? isOutbreak(narrative) : false,
			traction,
		};
	});

	if (db && healLinks.length) {
		for (const link of healLinks.slice(0, 30)) {
			await dbRun(
				db,
				`INSERT OR IGNORE INTO narrative_launches (narrative_id, launch_id, pinned)
         VALUES (?, ?, 0)`,
				[link.narrativeId, link.launchId],
			).catch(() => null);
		}
	}

	return matched;
}

async function computeDesk(opts?: {
	/** HTTP path: fewer CG calls so free-tier Workers stay under Error 1102. */
	light?: boolean;
}): Promise<OutbreakDeskResponse> {
	const light = opts?.light === true;
	const [outbreaks, listed] = await Promise.all([
		listOutbreakCards(),
		fetchTopSolanaMemes(MEME_LIMIT),
	]);
	const memes = await enrichMemesWithCgSolanaMints(listed);

	const solanaLaunches = outbreaks.flatMap((card) =>
		card.launches.filter(isSolanaLaunch),
	);
	// CoinGecko batch first; Dex fills long-tail gaps (liquidity / 24h / FDV).
	const [cgPrices, dexPrices] = solanaLaunches.length
		? await Promise.all([
				fetchCoinGeckoTokenPrices(solanaLaunches, { maxRequests: 1 }),
				fetchDexTokenPrices(solanaLaunches),
			])
		: [new Map<string, PriceTick>(), new Map<string, PriceTick>()];
	const prices = new Map<string, PriceTick>();
	for (const launch of solanaLaunches) {
		const merged = mergeTick(
			cgPrices.get(launch.id),
			dexPrices.get(launch.id),
		);
		if (merged) prices.set(launch.id, merged);
	}

	const rows = buildRows(outbreaks, prices);
	if (!light) await fillLeadMarketGaps(rows);
	const enrichCap = light ? 6 : 12;
	await attachLeadHolders(rows, {
		maxLeads: enrichCap,
		// Label-based LP on light path; full pool match on cron/heavy.
		matchPools: !light,
	});
	await attachLeadSparklines(rows, {
		maxLeads: enrichCap,
		poolFallback: !light,
	});
	// Desk keeps only CoinGecko's current top 30 — drop anything outside the list.
	const matchedMemes = (await matchMemesToNarratives(memes)).slice(
		0,
		MEME_LIMIT,
	);

	return {
		updatedAt: nowIso(),
		rows,
		memes: matchedMemes,
		totalMarketFdvUsd: rows.reduce((sum, row) => sum + row.marketFdvUsd, 0),
		source: "coingecko",
	};
}

function parseSnapshotPayload(raw: string): OutbreakDeskResponse | null {
	try {
		const parsed = JSON.parse(raw) as OutbreakDeskResponse;
		if (!Array.isArray(parsed.memes)) parsed.memes = [];
		for (const meme of parsed.memes) {
			if (!meme.traction) meme.traction = emptyTraction();
		}
		if (!Array.isArray(parsed.rows)) parsed.rows = [];
		return parsed;
	} catch {
		return null;
	}
}

async function readSnapshot(
	db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
	opts?: { allowStale?: boolean },
): Promise<OutbreakDeskResponse | null> {
	const row = await dbFirst<{ payload_json: string; computed_at: string }>(
		db,
		`SELECT payload_json, computed_at FROM outbreak_desk_snapshots WHERE id = ?`,
		[SNAPSHOT_ID],
	);
	if (!row) return null;
	if (!opts?.allowStale) {
		const age = Date.now() - Date.parse(row.computed_at);
		if (!Number.isFinite(age) || age > SNAPSHOT_TTL_MS) return null;
	}
	return parseSnapshotPayload(row.payload_json);
}

async function writeSnapshot(
	db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
	payload: OutbreakDeskResponse,
): Promise<void> {
	await dbRun(
		db,
		`INSERT INTO outbreak_desk_snapshots (id, payload_json, computed_at)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       payload_json = excluded.payload_json,
       computed_at = excluded.computed_at`,
		[SNAPSHOT_ID, JSON.stringify(payload), payload.updatedAt],
	);
}

export async function getOutbreakDesk(opts?: {
	forceRefresh?: boolean;
}): Promise<OutbreakDeskResponse> {
	const db = await getDb();
	let stale: OutbreakDeskResponse | null = null;
	if (db) {
		await ensureHandleAndShareSchema(db);
		if (!opts?.forceRefresh) {
			const cached = await readSnapshot(db);
			if (cached) return cached;
		}
		// Keep last good board if a rebuild trips Cloudflare Error 1102.
		stale = await readSnapshot(db, { allowStale: true });
	}

	try {
		// Interactive loads stay light; cron/admin forceRefresh does the heavy pass.
		const payload = await computeDesk({ light: !opts?.forceRefresh });
		if (db) {
			try {
				await writeSnapshot(db, payload);
			} catch (error) {
				console.warn(
					"[desk] snapshot write failed",
					error instanceof Error ? error.message : error,
				);
			}
		}
		return payload;
	} catch (error) {
		console.warn(
			"[desk] compute failed",
			error instanceof Error ? error.message : error,
		);
		if (stale) return stale;
		throw error;
	}
}
