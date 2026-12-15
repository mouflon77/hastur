import { dbFirst, dbRun, getDb } from "#/data/db";
import { memoryUpdateLaunch } from "#/data/memory";
import type { Launch } from "#/data/types";
import {
	fetchDexTokenPrices,
	fetchGeckoTokenPrices,
	fetchLaunchPrices,
	fetchLaunchSupplies,
	isStubPrice,
} from "#/modules/chain/prices";

/** Peak FDV from price ATH × supply, current FDV, and any stored peak. */
export function peakFdvUsd(
	launch: Pick<Launch, "ath_usd" | "ath_fdv_usd" | "final_fdv_usd" | "total_supply">,
	fdv: number | null,
): number | null {
	const fromAthPrice =
		launch.ath_usd != null &&
		launch.ath_usd > 0 &&
		launch.total_supply != null &&
		launch.total_supply > 0
			? launch.ath_usd * launch.total_supply
			: null;
	const candidates = [
		fromAthPrice,
		fdv,
		launch.final_fdv_usd,
		launch.ath_fdv_usd,
	].filter((n): n is number => n != null && Number.isFinite(n) && n > 0);
	if (!candidates.length) return null;
	return Math.max(...candidates);
}

/**
 * Fill supply + FDV + ATH FDV for one launch from Alchemy / Dex / Gecko.
 * Used when opening a lore so the chart header is not empty.
 */
export async function enrichLaunchValuation(launch: Launch): Promise<Launch> {
	const needsSupply =
		launch.total_supply == null || !(launch.total_supply > 0);
	const needsFdv = launch.final_fdv_usd == null || !(launch.final_fdv_usd > 0);
	const needsAth = launch.ath_fdv_usd == null || !(launch.ath_fdv_usd > 0);
	if (!needsSupply && !needsFdv && !needsAth) {
		const peak = peakFdvUsd(launch, launch.final_fdv_usd);
		if (
			peak != null &&
			(launch.ath_fdv_usd == null || peak > launch.ath_fdv_usd)
		) {
			return persistValuation(launch, {
				final_fdv_usd: launch.final_fdv_usd,
				ath_fdv_usd: peak,
				ath_fdv_at: launch.ath_fdv_at ?? launch.ath_at ?? new Date().toISOString(),
				total_supply: launch.total_supply,
			});
		}
		return launch;
	}

	let price: number | null =
		launch.final_price_usd != null && launch.final_price_usd > 0
			? launch.final_price_usd
			: launch.first_price_usd != null &&
					launch.first_price_usd > 0 &&
					!isStubPrice(launch.address, launch.first_price_usd)
				? launch.first_price_usd
				: null;

	if (price == null || needsFdv || needsAth) {
		const [dex, gecko, alchemy] = await Promise.all([
			fetchDexTokenPrices([launch]),
			fetchGeckoTokenPrices([launch]),
			fetchLaunchPrices([launch]),
		]);
		const tick =
			dex.get(launch.id) ??
			gecko.get(launch.id) ??
			alchemy.get(launch.id) ??
			null;
		if (tick && tick.price_usd > 0) price = tick.price_usd;
	}

	let supply = launch.total_supply;
	if (needsSupply || supply == null || !(supply > 0)) {
		const supplies = await fetchLaunchSupplies([launch]);
		supply = supplies.get(launch.id) ?? supply;
	}

	const fdv =
		price != null && supply != null && supply > 0 ? price * supply : launch.final_fdv_usd;
	const next: Launch = {
		...launch,
		total_supply: supply ?? launch.total_supply,
		final_fdv_usd: fdv,
		...(price != null
			? {
					final_price_usd:
						launch.lifecycle_stage === "dust"
							? (launch.final_price_usd ?? price)
							: price,
				}
			: {}),
	};
	const athFdv = peakFdvUsd(next, fdv);
	if (athFdv == null && fdv == null) return launch;

	const now = new Date().toISOString();
	const raised =
		athFdv != null &&
		(launch.ath_fdv_usd == null || athFdv > launch.ath_fdv_usd);
	return persistValuation(next, {
		total_supply: next.total_supply,
		final_fdv_usd: fdv,
		final_price_usd: next.final_price_usd,
		ath_fdv_usd: athFdv,
		ath_fdv_at: raised
			? (launch.ath_at ?? now)
			: (launch.ath_fdv_at ?? launch.ath_at ?? now),
		...(price != null &&
		(launch.first_price_usd == null ||
			launch.first_price_usd <= 0 ||
			isStubPrice(launch.address, launch.first_price_usd))
			? { first_price_usd: price }
			: {}),
		...(price != null &&
		(launch.ath_usd == null ||
			isStubPrice(launch.address, launch.ath_usd) ||
			price >= (launch.ath_usd ?? 0))
			? { ath_usd: Math.max(price, launch.ath_usd ?? 0), ath_at: now }
			: {}),
	});
}

/** Raise stored FDV / ATH from a browser Gecko read (Worker IP is rate-limited). */
export async function applyExternalValuation(
	launchId: string,
	input: { fdvUsd?: number | null; athFdvUsd?: number | null },
): Promise<void> {
	const db = await getDb();
	const fdv =
		input.fdvUsd != null && Number.isFinite(input.fdvUsd) && input.fdvUsd > 0
			? input.fdvUsd
			: null;
	const athIn =
		input.athFdvUsd != null &&
		Number.isFinite(input.athFdvUsd) &&
		input.athFdvUsd > 0
			? input.athFdvUsd
			: null;
	if (fdv == null && athIn == null) return;

	if (!db) {
		memoryUpdateLaunch(launchId, {
			...(fdv != null ? { final_fdv_usd: fdv } : {}),
			...(athIn != null
				? { ath_fdv_usd: athIn, ath_fdv_at: new Date().toISOString() }
				: {}),
		});
		return;
	}

	const row = await dbFirst<{
		final_fdv_usd: number | null;
		ath_fdv_usd: number | null;
		ath_fdv_at: string | null;
		ath_usd: number | null;
		total_supply: number | null;
		ath_at: string | null;
	}>(
		db,
		`SELECT final_fdv_usd, ath_fdv_usd, ath_fdv_at, ath_usd, total_supply, ath_at
     FROM launches WHERE id = ?`,
		[launchId],
	);
	if (!row) return;

	const peak = peakFdvUsd(
		{
			ath_usd: row.ath_usd,
			ath_fdv_usd: row.ath_fdv_usd,
			final_fdv_usd: fdv ?? row.final_fdv_usd,
			total_supply: row.total_supply,
		},
		athIn ?? fdv,
	);
	const now = new Date().toISOString();
	const raised =
		peak != null && (row.ath_fdv_usd == null || peak > Number(row.ath_fdv_usd));
	await dbRun(
		db,
		`UPDATE launches SET
       final_fdv_usd = COALESCE(?, final_fdv_usd),
       ath_fdv_usd = COALESCE(?, ath_fdv_usd),
       ath_fdv_at = CASE WHEN ? = 1 THEN ? ELSE COALESCE(ath_fdv_at, ath_at, ?) END
     WHERE id = ?`,
		[
			fdv,
			peak,
			raised ? 1 : 0,
			row.ath_at ?? now,
			now,
			launchId,
		],
	);
}

async function persistValuation(
	launch: Launch,
	patch: Partial<Launch>,
): Promise<Launch> {
	const db = await getDb();
	const next = { ...launch, ...patch };
	if (!db) {
		memoryUpdateLaunch(launch.id, patch);
		return next;
	}
	const keys = Object.keys(patch) as Array<keyof Launch>;
	if (!keys.length) return launch;
	const sets = keys.map((k) => `${k} = ?`).join(", ");
	const values = keys.map((k) => {
		const v = patch[k];
		return v === undefined ? null : v;
	});
	await dbRun(db, `UPDATE launches SET ${sets} WHERE id = ?`, [
		...values,
		launch.id,
	]);
	return next;
}
