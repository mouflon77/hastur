import { dbAll, dbRun, getDb, newId, nowIso } from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";

export type DeskTradeSide = "buy" | "sell";

export type DeskTradeRow = {
	id: string;
	member_email: string;
	wallet: string;
	side: DeskTradeSide;
	mint: string;
	symbol: string;
	qty_atomic: string;
	qty_ui: number;
	sol_atomic: string;
	price_usd: number | null;
	fee_bps: number;
	signature: string;
	created_at: string;
};

export type DeskPosition = {
	mint: string;
	symbol: string;
	qtyUi: number;
	avgCostSolPerToken: number | null;
	/** Weighted average token USD fill from ledger (buys). */
	avgCostUsdPerToken: number | null;
	costBasisSol: number;
	firstBuyAt: string | null;
	trades: DeskTradeRow[];
};

export async function insertDeskTrade(input: {
	memberEmail: string;
	wallet: string;
	side: DeskTradeSide;
	mint: string;
	symbol: string;
	qtyAtomic: string;
	qtyUi: number;
	solAtomic: string;
	priceUsd: number | null;
	feeBps: number;
	signature: string;
}): Promise<DeskTradeRow> {
	const db = await getDb();
	if (!db) throw new Error("Database unavailable");
	await ensureHandleAndShareSchema(db);
	const id = newId();
	const createdAt = nowIso();
	await dbRun(
		db,
		`INSERT INTO desk_trades (
       id, member_email, wallet, side, mint, symbol,
       qty_atomic, qty_ui, sol_atomic, price_usd, fee_bps, signature, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		[
			id,
			input.memberEmail.toLowerCase(),
			input.wallet,
			input.side,
			input.mint,
			input.symbol,
			input.qtyAtomic,
			input.qtyUi,
			input.solAtomic,
			input.priceUsd,
			input.feeBps,
			input.signature,
			createdAt,
		],
	);
	return {
		id,
		member_email: input.memberEmail.toLowerCase(),
		wallet: input.wallet,
		side: input.side,
		mint: input.mint,
		symbol: input.symbol,
		qty_atomic: input.qtyAtomic,
		qty_ui: input.qtyUi,
		sol_atomic: input.solAtomic,
		price_usd: input.priceUsd,
		fee_bps: input.feeBps,
		signature: input.signature,
		created_at: createdAt,
	};
}

export async function listDeskTradesForWallet(
	wallet: string,
	opts?: { mint?: string; limit?: number },
): Promise<DeskTradeRow[]> {
	const db = await getDb();
	if (!db) return [];
	await ensureHandleAndShareSchema(db);
	const limit = Math.min(500, Math.max(1, opts?.limit ?? 200));
	if (opts?.mint) {
		return dbAll<DeskTradeRow>(
			db,
			`SELECT * FROM desk_trades
       WHERE wallet = ? AND LOWER(mint) = LOWER(?)
       ORDER BY created_at ASC
       LIMIT ?`,
			[wallet, opts.mint, limit],
		);
	}
	return dbAll<DeskTradeRow>(
		db,
		`SELECT * FROM desk_trades
     WHERE wallet = ?
     ORDER BY created_at ASC
     LIMIT ?`,
		[wallet, limit],
	);
}

/** Desk PnL ledger for a Hastur account (any wallet they traded with). */
export async function listDeskTradesForMember(
	memberEmail: string,
	opts?: { limit?: number },
): Promise<DeskTradeRow[]> {
	const db = await getDb();
	if (!db) return [];
	await ensureHandleAndShareSchema(db);
	const limit = Math.min(500, Math.max(1, opts?.limit ?? 200));
	return dbAll<DeskTradeRow>(
		db,
		`SELECT * FROM desk_trades
     WHERE LOWER(member_email) = LOWER(?)
     ORDER BY created_at ASC
     LIMIT ?`,
		[memberEmail, limit],
	);
}

/** Map signature → latest matching Desk trade (for treasury fee attribution). */
export async function mapDeskTradesBySignatures(
	signatures: string[],
): Promise<Map<string, DeskTradeRow>> {
	const out = new Map<string, DeskTradeRow>();
	const unique = [
		...new Set(signatures.map((s) => s.trim()).filter(Boolean)),
	];
	if (!unique.length) return out;
	const db = await getDb();
	if (!db) return out;
	await ensureHandleAndShareSchema(db);
	// D1 bind limit — chunk
	const chunkSize = 40;
	for (let i = 0; i < unique.length; i += chunkSize) {
		const chunk = unique.slice(i, i + chunkSize);
		const placeholders = chunk.map(() => "?").join(",");
		const rows = await dbAll<DeskTradeRow>(
			db,
			`SELECT * FROM desk_trades
       WHERE signature IN (${placeholders})
       ORDER BY created_at DESC`,
			chunk,
		);
		for (const row of rows) {
			if (!out.has(row.signature)) out.set(row.signature, row);
		}
	}
	return out;
}

export async function searchDeskTradesByPerson(opts: {
	query: string;
	limit?: number;
}): Promise<DeskTradeRow[]> {
	const db = await getDb();
	if (!db) return [];
	await ensureHandleAndShareSchema(db);
	const q = opts.query.trim().toLowerCase();
	if (!q) return [];
	const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
	const like = `%${q}%`;
	return dbAll<DeskTradeRow>(
		db,
		`SELECT dt.* FROM desk_trades dt
     LEFT JOIN members m ON m.email = dt.member_email COLLATE NOCASE
     LEFT JOIN admins a ON a.email = dt.member_email COLLATE NOCASE
     WHERE LOWER(dt.member_email) LIKE ?
        OR LOWER(COALESCE(m.name, '')) LIKE ?
        OR LOWER(COALESCE(a.name, '')) LIKE ?
        OR LOWER(dt.wallet) LIKE ?
        OR LOWER(dt.symbol) LIKE ?
     ORDER BY dt.created_at DESC
     LIMIT ?`,
		[like, like, like, like, like, limit],
	);
}

/** Average cost in SOL + USD per token; sells reduce qty at avg cost. */
export function positionsFromTrades(trades: DeskTradeRow[]): DeskPosition[] {
	const byMint = new Map<
		string,
		{
			symbol: string;
			qty: number;
			costSol: number;
			costUsd: number;
			usdQty: number;
			firstBuyAt: string | null;
			trades: DeskTradeRow[];
		}
	>();

	for (const t of trades) {
		const key = t.mint.toLowerCase();
		const cur = byMint.get(key) ?? {
			symbol: t.symbol,
			qty: 0,
			costSol: 0,
			costUsd: 0,
			usdQty: 0,
			firstBuyAt: null,
			trades: [],
		};
		cur.trades.push(t);
		const sol = Number(t.sol_atomic) / 1e9;
		if (t.side === "buy") {
			cur.qty += t.qty_ui;
			cur.costSol += sol;
			if (t.price_usd != null && t.price_usd > 0 && t.qty_ui > 0) {
				cur.costUsd += t.price_usd * t.qty_ui;
				cur.usdQty += t.qty_ui;
			}
			if (!cur.firstBuyAt) cur.firstBuyAt = t.created_at;
		} else {
			const sellQty = Math.min(cur.qty, t.qty_ui);
			if (cur.qty > 0 && sellQty > 0) {
				const avgSol = cur.costSol / cur.qty;
				cur.costSol = Math.max(0, cur.costSol - avgSol * sellQty);
				if (cur.usdQty > 0) {
					const avgUsd = cur.costUsd / cur.usdQty;
					const usdSell = Math.min(cur.usdQty, sellQty);
					cur.costUsd = Math.max(0, cur.costUsd - avgUsd * usdSell);
					cur.usdQty = Math.max(0, cur.usdQty - usdSell);
				}
				cur.qty = Math.max(0, cur.qty - sellQty);
			}
		}
		cur.symbol = t.symbol || cur.symbol;
		byMint.set(key, cur);
	}

	const out: DeskPosition[] = [];
	for (const [mint, cur] of byMint) {
		if (cur.qty <= 1e-12) continue;
		out.push({
			mint,
			symbol: cur.symbol,
			qtyUi: cur.qty,
			avgCostSolPerToken: cur.qty > 0 ? cur.costSol / cur.qty : null,
			avgCostUsdPerToken: cur.usdQty > 0 ? cur.costUsd / cur.usdQty : null,
			costBasisSol: cur.costSol,
			firstBuyAt: cur.firstBuyAt,
			trades: cur.trades,
		});
	}
	return out;
}

export async function updateDeskTradeFill(
	id: string,
	opts: { priceUsd: number; qtyUi?: number; solAtomic?: string },
): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureHandleAndShareSchema(db);
	if (opts.qtyUi != null && opts.solAtomic) {
		await dbRun(
			db,
			`UPDATE desk_trades SET price_usd = ?, qty_ui = ?, sol_atomic = ? WHERE id = ?`,
			[opts.priceUsd, opts.qtyUi, opts.solAtomic, id],
		);
	} else {
		await dbRun(db, `UPDATE desk_trades SET price_usd = ? WHERE id = ?`, [
			opts.priceUsd,
			id,
		]);
	}
}
