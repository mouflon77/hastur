import { dbFirst, dbRun, getDb, nowIso } from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";

export async function getAppSetting(key: string): Promise<string | null> {
	const db = await getDb();
	if (!db) return null;
	await ensureHandleAndShareSchema(db);
	const row = await dbFirst<{ value: string }>(
		db,
		`SELECT value FROM app_settings WHERE key = ?`,
		[key],
	);
	return row?.value?.trim() || null;
}

export async function setAppSetting(
	key: string,
	value: string,
	updatedBy?: string | null,
): Promise<void> {
	const db = await getDb();
	if (!db) throw new Error("Database unavailable");
	await ensureHandleAndShareSchema(db);
	await dbRun(
		db,
		`INSERT INTO app_settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
		[key, value, nowIso(), updatedBy ?? null],
	);
}

export const SWAP_FEE_BPS_KEY = "swap_platform_fee_bps";

function linkedWalletKey(email: string): string {
	return `linked_solana_wallet:${email.trim().toLowerCase()}`;
}

export async function getLinkedSolanaWallet(
	email: string,
): Promise<string | null> {
	return getAppSetting(linkedWalletKey(email));
}

export async function setLinkedSolanaWallet(
	email: string,
	wallet: string,
): Promise<void> {
	await setAppSetting(linkedWalletKey(email), wallet.trim(), email);
}

export async function clearLinkedSolanaWallet(email: string): Promise<void> {
	const db = await getDb();
	if (!db) return;
	await ensureHandleAndShareSchema(db);
	await dbRun(db, `DELETE FROM app_settings WHERE key = ?`, [
		linkedWalletKey(email),
	]);
}
