import {
	dbAll,
	dbAllInChunks,
	dbFirst,
	dbRun,
	getDb,
	newId,
	nowIso,
} from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";
import {
	memoryAddTick,
	memoryGetSettings,
	memoryLatestTick,
	memoryLaunchStoryBands,
	memoryListLaunches,
	memoryPruneTicks,
	memoryUpdateLaunch,
} from "#/data/memory";
import { recordDustLane } from "#/data/queries/analytics";
import { mapLaunch, mapSettings } from "#/data/rows";
import type { Launch, LifecycleSettings } from "#/data/types";
import { coinGeckoPrimaryEnabled } from "#/modules/chain/client";
import { fetchCoinGeckoTokenPrices } from "#/modules/chain/coingecko";
import { fetchPonsGraduations } from "#/modules/chain/pons";
import {
	type PriceTick,
	fetchDexTokenPrices,
	fetchGeckoTokenPrices,
	fetchLaunchPrices,
	fetchLaunchSupplies,
	isStubPrice,
} from "#/modules/chain/prices";
import { fetchPumpfunGraduations } from "#/modules/chain/pumpfun";

type PriceSource = "coingecko" | "dexscreener" | "geckoterminal" | "alchemy";

/** One price batch. Unpriced coins go first, then the stalest highs. */
const MAX_PRICE_TICKS = 30;

function priceRank(launch: Launch): number {
	const at = launch.ath_at ? Date.parse(launch.ath_at) : 0;
	const tried = Number.isFinite(at) && at > 0 ? at : 0;
	const first = launch.first_price_usd;
	const missing =
		first == null || first <= 0 || isStubPrice(launch.address, first);
	// Never priced and never attempted sorts first. A miss stamps ath_at so the
	// same coin does not sit at the front of every run.
	if (missing) return tried;
	return tried > 0 ? tried : 1;
}

type StoryBand = "outbreak" | "endemic" | "controlled";

function isStoryBand(band: string | null | undefined): band is StoryBand {
	return band === "outbreak" || band === "endemic" || band === "controlled";
}

/** Strongest story on the coin. Outbreak outranks Forming, which outranks Early. */
async function launchStoryBands(ids: string[]): Promise<Map<string, StoryBand>> {
	const db = await getDb();
	if (!db) {
		const bands = new Map<string, StoryBand>();
		for (const [id, band] of memoryLaunchStoryBands()) {
			if (isStoryBand(band)) bands.set(id, band);
		}
		return bands;
	}
	const rows = await dbAllInChunks<{
		launch_id: string;
		sentiment_band: string | null;
	}>(
		db,
		(inSql) =>
			`SELECT nl.launch_id AS launch_id, n.sentiment_band AS sentiment_band
       FROM narrative_launches nl
       JOIN narratives n ON n.id = nl.narrative_id
       WHERE nl.launch_id IN ${inSql}`,
		ids,
	);
	const rank: Record<StoryBand, number> = { outbreak: 3, endemic: 2, controlled: 1 };
	const bands = new Map<string, StoryBand>();
	for (const row of rows) {
		const band = row.sentiment_band;
		if (!isStoryBand(band)) continue;
		const prev = bands.get(row.launch_id);
		if (!prev || rank[band] > rank[prev]) bands.set(row.launch_id, band);
	}
	return bands;
}

/**
 * The coin cron only prices a few mints. Story coins go first so an outbreak
 * token is not stuck behind brand-new coins Dex cannot price yet.
 * Two outbreak, one forming, one early, then whatever is still due.
 */
function pickPriceTargets(
	active: Launch[],
	bands: Map<string, StoryBand>,
	limit: number,
): Launch[] {
	const groups: Record<StoryBand | "other", Launch[]> = {
		outbreak: [],
		endemic: [],
		controlled: [],
		other: [],
	};
	for (const launch of active) {
		const band = bands.get(launch.id);
		groups[band ?? "other"].push(launch);
	}
	const byNeed = (a: Launch, b: Launch) =>
		priceRank(a) - priceRank(b) ||
		new Date(a.launched_at).getTime() - new Date(b.launched_at).getTime();
	for (const list of Object.values(groups)) list.sort(byNeed);

	const picked: Launch[] = [];
	const take = (key: StoryBand | "other", count: number) => {
		const list = groups[key];
		let got = 0;
		while (got < count && list.length && picked.length < limit) {
			const next = list.shift();
			if (!next) break;
			picked.push(next);
			got += 1;
		}
	};
	take("outbreak", 2);
	take("endemic", 1);
	take("controlled", 1);
	for (const key of ["outbreak", "endemic", "controlled", "other"] as const) {
		take(key, limit);
	}
	return picked;
}

export async function getLifecycleSettings(): Promise<LifecycleSettings> {
	const db = await getDb();
	if (!db) return memoryGetSettings();
	const row = await dbFirst(
		db,
		`SELECT * FROM lifecycle_settings WHERE id = 1`,
	);
	return row ? mapSettings(row) : memoryGetSettings();
}

async function loadLaunches(): Promise<Launch[]> {
	const db = await getDb();
	if (!db) return memoryListLaunches();
	await ensureHandleAndShareSchema(db);
	return (await dbAll(db, `SELECT * FROM launches`)).map(mapLaunch);
}

async function patchLaunch(id: string, patch: Partial<Launch>) {
	const db = await getDb();
	if (!db) return memoryUpdateLaunch(id, patch);

	const keys = Object.keys(patch) as Array<keyof Launch>;
	if (!keys.length) return;
	const sets = keys.map((k) => `${k} = ?`).join(", ");
	const values = keys.map((k) => {
		const v = patch[k];
		return v === undefined ? null : v;
	});
	await dbRun(db, `UPDATE launches SET ${sets} WHERE id = ?`, [...values, id]);
}

async function addTick(launchId: string, price: number, mcap: number | null) {
	const db = await getDb();
	if (!db) {
		memoryAddTick(launchId, price, mcap);
		return;
	}
	await dbRun(
		db,
		`INSERT INTO launch_ticks (id, launch_id, price_usd, mcap_usd, observed_at)
     VALUES (?, ?, ?, ?, ?)`,
		[newId(), launchId, price, mcap, nowIso()],
	);
}

export async function pruneTicks(launchId: string) {
	const db = await getDb();
	if (!db) {
		memoryPruneTicks(launchId);
		return;
	}
	await dbRun(db, `DELETE FROM launch_ticks WHERE launch_id = ?`, [launchId]);
}

const WEEK_MS = 7 * 24 * 3600_000;

/**
 * Dust ends the coin.
 * - No real price after the idle window (default 24h): the new-coin day is over.
 * - Real price down dust_drawdown_pct from ATH: the run is over.
 * - Older than 7 days: stop even if it never quite died.
 */
function shouldDust(
	launch: Launch,
	settings: LifecycleSettings,
	latestPrice: number | null,
	now = Date.now(),
): boolean {
	const launched = new Date(launch.launched_at).getTime();
	if (!Number.isFinite(launched)) return false;
	const age = now - launched;
	if (age >= WEEK_MS) return true;
	const idleMs = Number(settings.dust_idle_hours) * 3600_000;
	const price = latestPrice ?? launch.ath_usd ?? launch.first_price_usd;
	const real =
		price != null && price > 0 && !isStubPrice(launch.address, price);
	if (!real) return age >= idleMs;
	const ath = launch.ath_usd;
	if (ath == null || ath <= 0 || isStubPrice(launch.address, ath)) return false;
	const drawdown = ((ath - price) / ath) * 100;
	return drawdown >= Number(settings.dust_drawdown_pct);
}

/** Apply the age rules without a price call. A few per pass so the cron stays small. */
async function markDust(
	launches: Launch[],
	settings: LifecycleSettings,
): Promise<number> {
	const due = launches
		.filter(
			(launch) =>
				launch.lifecycle_stage !== "dust" && shouldDust(launch, settings, null),
		)
		.sort(
			(a, b) =>
				new Date(a.launched_at).getTime() - new Date(b.launched_at).getTime(),
		)
		.slice(0, 40);
	const now = new Date().toISOString();
	for (const launch of due) {
		await patchLaunch(launch.id, {
			lifecycle_stage: "dust",
			dust_at: now,
		});
		await recordDustLane(launch.id, launch.launched_at, now);
		launch.lifecycle_stage = "dust";
		launch.dust_at = now;
	}
	return due.length;
}

export async function runLifecyclePass(opts?: { maxTicks?: number }): Promise<{
	graduated: number;
	ticked: number;
	dusted: number;
}> {
	const settings = await getLifecycleSettings();
	const launches = await loadLaunches();
	const active = launches.filter((l) => l.lifecycle_stage !== "dust");
	const bands = await launchStoryBands(active.map((launch) => launch.id));
	// Price before the idle close, so a coin that just arrived can record a high
	// in the same run instead of waiting out the 24h no-price rule.
	const toTick = pickPriceTargets(
		active,
		bands,
		opts?.maxTicks ?? MAX_PRICE_TICKS,
	);

	const pumpMints = toTick
		.filter((l) => l.venue === "pumpfun")
		.map((l) => l.address);
	const [pumpGrads, ponsGrads] = await Promise.all([
		fetchPumpfunGraduations(pumpMints),
		fetchPonsGraduations(),
	]);
	const gradSet = new Set(
		[...pumpGrads, ...ponsGrads].map((a) => a.toLowerCase()),
	);

	let graduated = 0;
	let ticked = 0;
	let dusted = 0;

	// Waterfall: CoinGecko (when enabled) -> DexScreener -> GeckoTerminal -> Alchemy.
	// Each stage only sees coins the earlier stages left unpriced.
	const coingeckoFirst = await coinGeckoPrimaryEnabled();
	const coingeckoPrices = coingeckoFirst
		? await fetchCoinGeckoTokenPrices(toTick)
		: new Map<string, PriceTick>();
	const afterCoingecko = toTick.filter(
		(launch) => !coingeckoPrices.has(launch.id),
	);
	const dexPrices = await fetchDexTokenPrices(afterCoingecko);
	const afterDex = afterCoingecko.filter((launch) => !dexPrices.has(launch.id));
	const geckoPrices = afterDex.length
		? await fetchGeckoTokenPrices(afterDex)
		: new Map<string, PriceTick>();
	const missing = afterDex.filter((launch) => !geckoPrices.has(launch.id));
	const alchemyPrices = missing.length
		? await fetchLaunchPrices(missing)
		: new Map<string, PriceTick | null>();
	// Each stage only receives coins the earlier stages missed, so the sets are
	// disjoint and every priced coin has exactly one source.
	const priceById = new Map<string, PriceTick | null>();
	const sourceById = new Map<string, PriceSource>();
	const mergePrices = (
		prices: Iterable<[string, PriceTick | null]>,
		source: PriceSource,
	) => {
		for (const [id, tick] of prices) {
			if (!tick) continue;
			priceById.set(id, tick);
			sourceById.set(id, source);
		}
	};
	mergePrices(alchemyPrices, "alchemy");
	mergePrices(geckoPrices, "geckoterminal");
	mergePrices(dexPrices, "dexscreener");
	mergePrices(coingeckoPrices, "coingecko");
	const supplyById = await fetchLaunchSupplies(
		toTick.filter(
			(launch) => launch.total_supply == null || launch.total_supply <= 0,
		),
	);

	for (const launch of toTick) {
		try {
			// Graduate
			if (
				launch.lifecycle_stage === "launched" &&
				(gradSet.has(launch.address.toLowerCase()) ||
					(launch.venue === "pons" &&
						launch.chain === "robinhood" &&
						launch.first_price_usd))
			) {
				await patchLaunch(launch.id, {
					lifecycle_stage: "graduated",
					graduated_at: new Date().toISOString(),
				});
				launch.lifecycle_stage = "graduated";
				graduated += 1;
			}

			const tick = priceById.get(launch.id) ?? null;
			if (!tick) {
				const storedFirst = launch.first_price_usd;
				const priced =
					storedFirst != null &&
					storedFirst > 0 &&
					!isStubPrice(launch.address, storedFirst);
				if (!priced) {
					const missedAt = new Date().toISOString();
					await patchLaunch(launch.id, { ath_at: missedAt });
					launch.ath_at = missedAt;
				}
				continue;
			}
			await addTick(launch.id, tick.price_usd, tick.mcap_usd);
			ticked += 1;

			const now = new Date().toISOString();
			const storedFirst = launch.first_price_usd;
			const first =
				storedFirst != null && !isStubPrice(launch.address, storedFirst)
					? storedFirst
					: tick.price_usd;
			let ath = launch.ath_usd;
			let athAt = launch.ath_at;
			if (
				ath == null ||
				isStubPrice(launch.address, ath) ||
				tick.price_usd >= ath
			) {
				ath = tick.price_usd;
				athAt = now;
			}

			let stage = launch.lifecycle_stage;
			if (
				stage !== "dust" &&
				first > 0 &&
				(ath ?? 0) >= first * Number(settings.ath_multiple)
			) {
				stage = "ath";
			} else if (stage === "launched" && launch.graduated_at) {
				stage = "graduated";
			}

			const supply =
				launch.total_supply != null && launch.total_supply > 0
					? launch.total_supply
					: (supplyById.get(launch.id) ?? null);
			const fdv = supply != null ? tick.price_usd * supply : null;
			const peakFromPriceAth =
				ath != null &&
				ath > 0 &&
				supply != null &&
				supply > 0
					? ath * supply
					: null;
			let athFdv = launch.ath_fdv_usd;
			let athFdvAt = launch.ath_fdv_at;
			const peakCandidates = [athFdv, fdv, peakFromPriceAth].filter(
				(n): n is number => n != null && Number.isFinite(n) && n > 0,
			);
			if (peakCandidates.length) {
				const peak = Math.max(...peakCandidates);
				if (athFdv == null || peak > athFdv) {
					athFdv = peak;
					athFdvAt = athAt ?? now;
				}
			}
			const patch: Partial<Launch> = {
				first_price_usd: first,
				ath_usd: ath,
				ath_at: athAt,
				lifecycle_stage: stage,
				price_source: sourceById.get(launch.id) ?? null,
				...(supply != null
					? {
							total_supply: supply,
							final_fdv_usd: fdv,
							ath_fdv_usd: athFdv,
							ath_fdv_at: athFdvAt,
						}
					: {}),
			};

			launch.first_price_usd = first;
			launch.ath_usd = ath;
			launch.ath_at = athAt;
			if (supply != null) {
				launch.total_supply = supply;
				launch.final_fdv_usd = fdv;
				launch.ath_fdv_usd = athFdv;
				launch.ath_fdv_at = athFdvAt;
			}
			if (
				shouldDust(
					{ ...launch, ath_usd: ath, first_price_usd: first },
					settings,
					tick.price_usd,
				)
			) {
				patch.lifecycle_stage = "dust";
				patch.dust_at = now;
				patch.final_price_usd = tick.price_usd;
				patch.final_mcap_usd = tick.mcap_usd;
				launch.lifecycle_stage = "dust";
				launch.dust_at = now;
				await patchLaunch(launch.id, patch);
				await recordDustLane(launch.id, launch.launched_at, now);
				await pruneTicks(launch.id);
				dusted += 1;
				continue;
			}

			await patchLaunch(launch.id, patch);
		} catch (e) {
			console.error("[lifecycle] launch failed", launch.id, e);
		}
	}

	dusted += await markDust(launches, settings);
	return { graduated, ticked, dusted };
}

export { memoryLatestTick };
