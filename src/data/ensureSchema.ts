import { dbAll, dbRun, type HasturDb } from "#/data/db";

let ready: Promise<void> | null = null;

/**
 * The handle and share columns shipped in 0024. A long-lived local worker, or
 * a remote database that has not been migrated yet, still has the old tables.
 * Add the columns on the connection that is about to use them.
 */
export function ensureHandleAndShareSchema(db: HasturDb): Promise<void> {
	if (!ready) {
		ready = applyHandleAndShareSchema(db).catch((error) => {
			ready = null;
			throw error;
		});
	}
	return ready;
}

async function applyHandleAndShareSchema(db: HasturDb): Promise<void> {
	const changed = await ensureColumn(
		db,
		"admins",
		"name",
		`ALTER TABLE admins ADD COLUMN name TEXT`,
	);
	await dbRun(
		db,
		`CREATE UNIQUE INDEX IF NOT EXISTS admins_name_nocase
     ON admins (name COLLATE NOCASE)`,
	);
	const shareChanged = await ensureColumn(
		db,
		"narratives",
		"share_code",
		`ALTER TABLE narratives ADD COLUMN share_code TEXT`,
	);
	await dbRun(
		db,
		`CREATE UNIQUE INDEX IF NOT EXISTS narratives_share_code
     ON narratives (share_code)`,
	);
	await ensureColumn(
		db,
		"members",
		"handle_revoked",
		`ALTER TABLE members ADD COLUMN handle_revoked INTEGER NOT NULL DEFAULT 0`,
	);
	await ensureColumn(
		db,
		"launches",
		"total_supply",
		`ALTER TABLE launches ADD COLUMN total_supply REAL`,
	);
	await ensureColumn(
		db,
		"launches",
		"final_fdv_usd",
		`ALTER TABLE launches ADD COLUMN final_fdv_usd REAL`,
	);
	await ensureColumn(
		db,
		"launches",
		"ath_fdv_usd",
		`ALTER TABLE launches ADD COLUMN ath_fdv_usd REAL`,
	);
	await ensureColumn(
		db,
		"launches",
		"ath_fdv_at",
		`ALTER TABLE launches ADD COLUMN ath_fdv_at TEXT`,
	);
	// Runtime-only (no migration file): ADD COLUMN is not idempotent in D1, so a
	// migration would fail once the Worker has already added the column.
	await ensureColumn(
		db,
		"launches",
		"price_source",
		`ALTER TABLE launches ADD COLUMN price_source TEXT`,
	);
	await ensureColumn(
		db,
		"members",
		"terms_version",
		`ALTER TABLE members ADD COLUMN terms_version TEXT`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS member_logins (
       id TEXT PRIMARY KEY NOT NULL,
       email TEXT NOT NULL COLLATE NOCASE,
       logged_at TEXT NOT NULL
     )`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS member_logins_email_at
     ON member_logins (email, logged_at)`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS revoked_handles (
       handle TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
       email TEXT NOT NULL,
       revoked_at TEXT NOT NULL,
       revoked_by TEXT NOT NULL
     )`,
	);
	await ensureColumn(
		db,
		"signals",
		"impression_count",
		`ALTER TABLE signals ADD COLUMN impression_count INTEGER`,
	);
	const r0PeakAdded = await ensureColumn(
		db,
		"narratives",
		"r0_peak",
		`ALTER TABLE narratives ADD COLUMN r0_peak REAL`,
	);
	await ensureColumn(
		db,
		"narratives",
		"r0_peak_at",
		`ALTER TABLE narratives ADD COLUMN r0_peak_at TEXT`,
	);
	if (r0PeakAdded) {
		await dbRun(
			db,
			`UPDATE narratives
       SET
         r0_peak = COALESCE(
           (SELECT MAX(ns.r0) FROM narrative_sentiment ns WHERE ns.narrative_id = narratives.id),
           r0
         ),
         r0_peak_at = COALESCE(
           (
             SELECT ns.observed_at
             FROM narrative_sentiment ns
             WHERE ns.narrative_id = narratives.id AND ns.r0 IS NOT NULL
             ORDER BY ns.r0 DESC, ns.observed_at DESC
             LIMIT 1
           ),
           updated_at
         )
       WHERE r0_peak IS NULL AND r0 IS NOT NULL`,
		);
	}
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS narratives_r0_peak_desc
     ON narratives (r0_peak DESC, updated_at DESC)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS launches_ath_fdv_desc
     ON launches (ath_fdv_usd DESC, ath_fdv_at DESC)`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
       metric TEXT NOT NULL CHECK (metric IN ('ath', 'r0')),
       window TEXT NOT NULL CHECK (window IN ('6h', '12h', '1d', '1w', '1m')),
       payload_json TEXT NOT NULL,
       computed_at TEXT NOT NULL,
       PRIMARY KEY (metric, window)
     )`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS outbreak_desk_snapshots (
       id TEXT PRIMARY KEY,
       payload_json TEXT NOT NULL,
       computed_at TEXT NOT NULL
     )`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS coingecko_solana_mints (
       coingecko_id TEXT PRIMARY KEY,
       mint TEXT NOT NULL,
       symbol TEXT,
       updated_at TEXT NOT NULL
     )`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS coingecko_solana_mints_mint
     ON coingecko_solana_mints (mint COLLATE NOCASE)`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS desk_trades (
       id TEXT PRIMARY KEY,
       member_email TEXT NOT NULL,
       wallet TEXT NOT NULL,
       side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
       mint TEXT NOT NULL,
       symbol TEXT NOT NULL,
       qty_atomic TEXT NOT NULL,
       qty_ui REAL NOT NULL,
       sol_atomic TEXT NOT NULL,
       price_usd REAL,
       fee_bps INTEGER NOT NULL DEFAULT 40,
       signature TEXT NOT NULL,
       created_at TEXT NOT NULL
     )`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS desk_trades_wallet_mint
     ON desk_trades (wallet, mint, created_at)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS desk_trades_signature
     ON desk_trades (signature)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS desk_trades_member
     ON desk_trades (member_email, created_at)`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS app_settings (
       key TEXT PRIMARY KEY,
       value TEXT NOT NULL,
       updated_at TEXT NOT NULL,
       updated_by TEXT
     )`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS narrative_launches_launch_id
     ON narrative_launches (launch_id)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS launches_symbol_nocase
     ON launches (symbol COLLATE NOCASE)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS launches_name_nocase
     ON launches (name COLLATE NOCASE)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS launches_address_nocase
     ON launches (address COLLATE NOCASE)`,
	);
	await dbRun(
		db,
		`CREATE INDEX IF NOT EXISTS narratives_title_nocase
     ON narratives (title COLLATE NOCASE)`,
	);
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS d1_migrations (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       name TEXT UNIQUE,
       applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
     )`,
	);
	const purged = await dbAll<{ name: string }>(
		db,
		`SELECT name FROM d1_migrations WHERE name = '0037_purge_bad_auto_links.sql' LIMIT 1`,
	);
	if (purged.length === 0) {
		await dbRun(db, `DELETE FROM narrative_launches WHERE pinned = 0`);
		await dbRun(db, `DELETE FROM leaderboard_snapshots`);
		await dbRun(
			db,
			`INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0037_purge_bad_auto_links.sql')`,
		);
	}
	if (!changed && !shareChanged) return;
	await dbRun(
		db,
		`INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0024_handles_and_share.sql')`,
	);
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
