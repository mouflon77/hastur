import { dbAll, dbFirst, dbRun, getDb } from "#/data/db";
import {
	memoryDustLaneRows,
	memoryRecordDustLane,
	memoryStoryCoinSplit,
	memoryTokenAnalyticsRows,
} from "#/data/memory";
import {
	type AnalyticsLaunchRow,
	type AnalyticsLinkRow,
	type AnalyticsPeriod,
	type AthFdvPeak,
	aggregateTokenAnalytics,
	emptyStorySplit,
	type DustLaneEvent,
	laneFromBands,
	periodCutoff,
	type TokenAnalytics,
} from "#/lib/tokenAnalytics";
import { isStubPrice } from "#/modules/chain/prices";

/** A real fall from the high. The 24h no-price close has no high and no final price. */
function fellFromHigh(
	row: {
		address: string;
		ath_usd: number | null;
		final_price_usd: number | null;
	},
	drawdownPct: number,
): boolean {
	const ath = Number(row.ath_usd);
	const finalPrice = Number(row.final_price_usd);
	if (!(ath > 0) || !(finalPrice > 0)) return false;
	if (isStubPrice(row.address, ath) || isStubPrice(row.address, finalPrice))
		return false;
	return ((ath - finalPrice) / ath) * 100 >= drawdownPct;
}

/** Snapshot the story lane at the moment a token turns to dust. First write wins. */
export async function recordDustLane(
	launchId: string,
	launchedAt: string,
	dustedAt: string,
) {
	const db = await getDb();
	if (!db) {
		memoryRecordDustLane(launchId, launchedAt, dustedAt);
		return;
	}
	const rows = await dbAll<{ sentiment_band: string | null }>(
		db,
		`SELECT n.sentiment_band AS sentiment_band
     FROM narrative_launches nl
     INNER JOIN narratives n ON n.id = nl.narrative_id
     WHERE nl.launch_id = ?`,
		[launchId],
	);
	if (!rows.length) return;
	const lane = laneFromBands(rows.map((row) => row.sentiment_band));
	try {
		await dbRun(
			db,
			`INSERT OR IGNORE INTO launch_dust_lanes
         (launch_id, dusted_at, launched_at, lane)
       VALUES (?, ?, ?, ?)`,
			[launchId, dustedAt, launchedAt, lane],
		);
	} catch (error) {
		console.error("[analytics] dust lane write failed", launchId, error);
	}
}

export async function tokenAnalytics(
	period: AnalyticsPeriod,
): Promise<TokenAnalytics> {
	const cutoff = periodCutoff(period);
	const db = await getDb();
	if (!db) {
		const rows = memoryTokenAnalyticsRows(cutoff);
		const dust = memoryDustLaneRows(cutoff);
		const stats = aggregateTokenAnalytics(
			period,
			rows.launches,
			rows.links,
			dust.events,
			dust.since,
			rows.athPeaks,
		);
		stats.storiesByLane = memoryStoryCoinSplit(cutoff);
		return stats;
	}

	const launches = await dbAll<AnalyticsLaunchRow>(
		db,
		`SELECT id, lifecycle_stage, launched_at, dust_at, ath_fdv_usd, ath_fdv_at
     FROM launches
     WHERE (? IS NULL OR launched_at >= ?)
       AND id IN (SELECT launch_id FROM narrative_launches)`,
		[cutoff, cutoff],
	);
	const links = await dbAll<AnalyticsLinkRow>(
		db,
		`SELECT nl.launch_id AS launch_id,
            n.sentiment_band AS sentiment_band,
            s.source AS source,
            s.source_id AS source_id,
            s.url AS url
     FROM narrative_launches nl
     INNER JOIN narratives n ON n.id = nl.narrative_id
     LEFT JOIN narrative_signals ns ON ns.narrative_id = n.id
     LEFT JOIN signals s ON s.id = ns.signal_id
     WHERE nl.launch_id IN (
       SELECT id FROM launches WHERE (? IS NULL OR launched_at >= ?)
     )`,
		[cutoff, cutoff],
	);
	let dustTrackedSince: string | null = null;
	let dustEvents: DustLaneEvent[] = [];
	try {
		const mark = await dbFirst<{ marked_at: string }>(
			db,
			`SELECT marked_at FROM analytics_marks WHERE key = 'dust_lane'`,
		);
		dustTrackedSince = mark?.marked_at ?? null;
		const since = dustTrackedSince;
		const setting = await dbFirst<{ dust_drawdown_pct: number }>(
			db,
			`SELECT dust_drawdown_pct FROM lifecycle_settings WHERE id = 1`,
		);
		const drawdownPct = Number(setting?.dust_drawdown_pct) || 90;
		const rows = await dbAll<
			DustLaneEvent & {
				address: string;
				ath_usd: number | null;
				final_price_usd: number | null;
			}
		>(
			db,
			`SELECT d.dusted_at AS dusted_at,
              d.launched_at AS launched_at,
              d.lane AS lane,
              l.address AS address,
              l.ath_usd AS ath_usd,
              l.final_price_usd AS final_price_usd
       FROM launch_dust_lanes d
       INNER JOIN launches l ON l.id = d.launch_id
       WHERE (? IS NULL OR d.dusted_at >= ?)
         AND (? IS NULL OR d.dusted_at >= ?)
         AND EXISTS (
           SELECT 1 FROM narrative_launches nl WHERE nl.launch_id = d.launch_id
         )`,
			[cutoff, cutoff, since, since],
		);
		dustEvents = rows.filter((row) => fellFromHigh(row, drawdownPct));
	} catch (error) {
		console.error("[analytics] dust lanes unavailable", error);
	}
	let athPeaks: AthFdvPeak[] = [];
	try {
		athPeaks = (
			await dbAll<{
				launched_at: string;
				ath_fdv_at: string;
				ath_fdv_usd: number | null;
			}>(
				db,
				`SELECT launched_at, ath_fdv_at, ath_fdv_usd
         FROM launches
         WHERE ath_fdv_at IS NOT NULL
           AND ath_fdv_usd IS NOT NULL
           AND ath_fdv_usd > 0
           AND (? IS NULL OR ath_fdv_at >= ?)
           AND id IN (SELECT launch_id FROM narrative_launches)`,
				[cutoff, cutoff],
			)
		)
			.map((row) => ({
				launched_at: String(row.launched_at),
				ath_fdv_at: String(row.ath_fdv_at),
				ath_fdv_usd: Number(row.ath_fdv_usd),
			}))
			.filter((row) => Number.isFinite(row.ath_fdv_usd) && row.ath_fdv_usd > 0);
	} catch (error) {
		console.error("[analytics] ath fdv peaks unavailable", error);
	}

	const stats = aggregateTokenAnalytics(
		period,
		launches,
		links,
		dustEvents,
		dustTrackedSince,
		athPeaks,
	);
	stats.storiesByLane = await storyCoinSplit(db, cutoff);
	return stats;
}

async function storyCoinSplit(
	db: NonNullable<Awaited<ReturnType<typeof getDb>>>,
	cutoff: string | null,
): Promise<TokenAnalytics["storiesByLane"]> {
	const split = emptyStorySplit();
	const rows = await dbAll<{ lane: string; has_coin: number; n: number }>(
		db,
		`SELECT
       CASE
         WHEN n.sentiment_band = 'outbreak' THEN 'outbreak'
         WHEN n.sentiment_band = 'endemic' THEN 'forming'
         ELSE 'early'
       END AS lane,
       CASE
         WHEN EXISTS (
           SELECT 1 FROM narrative_launches nl WHERE nl.narrative_id = n.id
         ) THEN 1 ELSE 0
       END AS has_coin,
       COUNT(*) AS n
     FROM narratives n
     WHERE (? IS NULL OR n.updated_at >= ?)
     GROUP BY 1, 2`,
		[cutoff, cutoff],
	);
	for (const row of rows) {
		const lane =
			row.lane === "forming" || row.lane === "outbreak" ? row.lane : "early";
		const bucket = row.has_coin ? "coin" : "none";
		split[lane][bucket] += Number(row.n) || 0;
	}
	return split;
}
