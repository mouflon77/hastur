/**
 * Desk trades only against CoinGecko `platforms.solana` mints (verified list).
 * Never use a symbol-matched pump launch as the trade contract.
 */
import { dbAll, dbFirst, dbRun, getDb, nowIso } from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";
import {
	fetchCoinGeckoSolanaAddress,
	type CoinGeckoListedMeme,
} from "#/modules/chain/coingeckoEnrich";

const FETCH_BUDGET = 10;

export async function readCachedCgMints(
	ids: string[],
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	const db = await getDb();
	if (!db || !ids.length) return out;
	await ensureHandleAndShareSchema(db);
	const placeholders = ids.map(() => "?").join(",");
	const rows = await dbAll<{ coingecko_id: string; mint: string }>(
		db,
		`SELECT coingecko_id, mint FROM coingecko_solana_mints
     WHERE coingecko_id IN (${placeholders})`,
		ids,
	);
	for (const row of rows) {
		const mint = String(row.mint ?? "").trim();
		if (mint.length >= 32) out.set(String(row.coingecko_id), mint);
	}
	return out;
}

export async function writeCachedCgMint(opts: {
	coingeckoId: string;
	mint: string;
	symbol?: string;
}): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureHandleAndShareSchema(db);
	await dbRun(
		db,
		`INSERT INTO coingecko_solana_mints (coingecko_id, mint, symbol, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(coingecko_id) DO UPDATE SET
       mint = excluded.mint,
       symbol = excluded.symbol,
       updated_at = excluded.updated_at`,
		[
			opts.coingeckoId,
			opts.mint,
			opts.symbol ?? null,
			nowIso(),
		],
	);
}

/**
 * Fill `solanaAddress` from CoinGecko only (cache + live detail fetches).
 */
export async function enrichMemesWithCgSolanaMints(
	memes: CoinGeckoListedMeme[],
): Promise<CoinGeckoListedMeme[]> {
	if (!memes.length) return memes;
	const cached = await readCachedCgMints(memes.map((m) => m.id));
	const needFetch: CoinGeckoListedMeme[] = [];
	const next = memes.map((m) => {
		const hit = cached.get(m.id);
		if (hit) return { ...m, solanaAddress: hit };
		needFetch.push(m);
		return { ...m, solanaAddress: m.solanaAddress };
	});

	let fetched = 0;
	for (const meme of needFetch) {
		if (fetched >= FETCH_BUDGET) break;
		fetched += 1;
		const mint = await fetchCoinGeckoSolanaAddress(meme.id);
		if (!mint) continue;
		await writeCachedCgMint({
			coingeckoId: meme.id,
			mint,
			symbol: meme.symbol,
		});
		const idx = next.findIndex((m) => m.id === meme.id);
		if (idx >= 0) next[idx] = { ...next[idx]!, solanaAddress: mint };
	}
	return next;
}

/** True when mint is a CoinGecko-verified Desk top-30 Solana contract. */
export async function isDeskVerifiedMint(mint: string): Promise<boolean> {
	const want = mint.trim().toLowerCase();
	if (want.length < 32) return false;

	const db = await getDb();
	if (db) {
		await ensureHandleAndShareSchema(db);
		const row = await dbFirst<{ mint: string }>(
			db,
			`SELECT mint FROM coingecko_solana_mints WHERE LOWER(mint) = ? LIMIT 1`,
			[want],
		);
		if (row?.mint) return true;
	}

	try {
		const { getOutbreakDesk } = await import("#/data/queries/outbreakDesk");
		const desk = await getOutbreakDesk();
		return desk.memes.some(
			(m) => (m.solanaAddress ?? "").trim().toLowerCase() === want,
		);
	} catch {
		return false;
	}
}
