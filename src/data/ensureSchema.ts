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
	if (!changed && !shareChanged) return;
	await dbRun(
		db,
		`CREATE TABLE IF NOT EXISTS d1_migrations (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       name TEXT UNIQUE,
       applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
     )`,
	);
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
