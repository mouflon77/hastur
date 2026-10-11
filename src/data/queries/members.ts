import { normalizeEmail } from "#/data/adminTypes";
import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from "#/data/db";
import { ensureHandleAndShareSchema } from "#/data/ensureSchema";
import {
	memoryAddMember,
	memoryDeleteMember,
	memoryListMembers,
	memorySetMemberName,
} from "#/data/memory";
import { loginWeekStart } from "#/lib/terms";

export type MemberUser = {
	id: string;
	email: string;
	created_at: string;
	created_by: string | null;
	name: string | null;
	/** True after an admin revokes the handle, until the member chooses another. */
	handleRevoked: boolean;
	termsVersion: string | null;
	/** Login timestamps in the current week, newest first. */
	loginsThisWeek: string[];
};

function mapMember(row: Record<string, unknown>): MemberUser {
	const name = row.name == null ? "" : String(row.name).trim();
	return {
		id: String(row.id),
		email: normalizeEmail(String(row.email)),
		created_at: String(row.created_at),
		created_by: row.created_by ? String(row.created_by) : null,
		name: name || null,
		handleRevoked: row.handle_revoked === 1 || row.handle_revoked === true,
		termsVersion: row.terms_version ? String(row.terms_version) : null,
		loginsThisWeek: [],
	};
}

export async function listMembers(): Promise<MemberUser[]> {
	const db = await getDb();
	if (!db) return memoryListMembers();
	await ensureHandleAndShareSchema(db);
	const rows = await dbAll<Record<string, unknown>>(
		db,
		`SELECT id, email, created_at, created_by, name, handle_revoked, terms_version
     FROM members ORDER BY email`,
	);
	const members = rows.map(mapMember);
	const since = loginWeekStart();
	const logins = await dbAll<{ email: string; logged_at: string }>(
		db,
		`SELECT email, logged_at FROM member_logins WHERE logged_at >= ? ORDER BY logged_at DESC`,
		[since],
	);
	const byEmail = new Map<string, string[]>();
	for (const row of logins) {
		const email = normalizeEmail(row.email);
		const list = byEmail.get(email) ?? [];
		list.push(row.logged_at);
		byEmail.set(email, list);
	}
	return members.map((member) => ({
		...member,
		loginsThisWeek: byEmail.get(member.email) ?? [],
	}));
}

export async function findMemberByEmail(
	email: string,
): Promise<MemberUser | null> {
	const normalized = normalizeEmail(email);
	const members = await listMembers();
	return members.find((m) => m.email === normalized) ?? null;
}

export async function addMember(
	email: string,
	createdBy: string,
): Promise<MemberUser> {
	const normalized = normalizeEmail(email);
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
		throw new Error("Enter a valid email");
	}
	const db = await getDb();
	if (!db) return memoryAddMember(normalized, createdBy);
	const existing = await findMemberByEmail(normalized);
	if (existing) return existing;
	const row: MemberUser = {
		id: newId(),
		email: normalized,
		created_at: nowIso(),
		created_by: createdBy,
		name: null,
		handleRevoked: false,
		termsVersion: null,
		loginsThisWeek: [],
	};
	await dbRun(
		db,
		`INSERT INTO members (id, email, created_at, created_by, name) VALUES (?, ?, ?, ?, ?)`,
		[row.id, row.email, row.created_at, row.created_by, null],
	);
	return row;
}

export async function isHandleRevoked(name: string): Promise<boolean> {
	const key = name.trim().toLowerCase();
	if (!key) return false;
	const db = await getDb();
	if (!db) {
		const { memoryIsHandleRevoked } = await import("#/data/memory");
		return memoryIsHandleRevoked(key);
	}
	await ensureHandleAndShareSchema(db);
	const row = await dbFirst<{ handle: string }>(
		db,
		`SELECT handle FROM revoked_handles WHERE handle = ? COLLATE NOCASE LIMIT 1`,
		[key],
	);
	return row != null;
}

export async function revokeMemberHandle(
	email: string,
	revokedBy: string,
): Promise<void> {
	const member = await findMemberByEmail(email);
	if (!member) throw new Error("Member not found");
	if (!member.name) throw new Error("This member has no handle to revoke");
	const db = await getDb();
	if (!db) {
		const { memoryRevokeMemberHandle } = await import("#/data/memory");
		memoryRevokeMemberHandle(member.email, revokedBy);
		return;
	}
	await ensureHandleAndShareSchema(db);
	const now = nowIso();
	await dbRun(
		db,
		`INSERT OR REPLACE INTO revoked_handles (handle, email, revoked_at, revoked_by)
     VALUES (?, ?, ?, ?)`,
		[member.name, member.email, now, revokedBy],
	);
	await dbRun(
		db,
		`UPDATE members SET name = NULL, handle_revoked = 1 WHERE email = ? COLLATE NOCASE`,
		[member.email],
	);
}

export async function findMemberByName(
	name: string,
): Promise<MemberUser | null> {
	const db = await getDb();
	if (!db) {
		const members = await listMembers();
		const key = name.toLowerCase();
		return members.find((m) => m.name?.toLowerCase() === key) ?? null;
	}
	const rows = await dbAll<Record<string, unknown>>(
		db,
		`SELECT id, email, created_at, created_by, name, handle_revoked
     FROM members WHERE name = ? COLLATE NOCASE LIMIT 1`,
		[name],
	);
	return rows[0] ? mapMember(rows[0]) : null;
}

export async function updateMemberName(
	email: string,
	name: string,
): Promise<void> {
	const normalized = normalizeEmail(email);
	const db = await getDb();
	if (!db) {
		memorySetMemberName(normalized, name);
		return;
	}
	try {
		await dbRun(
			db,
			`UPDATE members SET name = ?, handle_revoked = 0 WHERE email = ? COLLATE NOCASE`,
			[name, normalized],
		);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		if (/unique/i.test(message)) throw new Error("That name is already taken");
		throw err;
	}
}

export async function deleteMember(email: string): Promise<void> {
	const normalized = normalizeEmail(email);
	const db = await getDb();
	if (!db) {
		memoryDeleteMember(normalized);
		return;
	}
	await dbRun(
		db,
		`DELETE FROM member_onboarding WHERE member_id IN (SELECT id FROM members WHERE email = ? COLLATE NOCASE)`,
		[normalized],
	);
	await dbRun(
		db,
		`DELETE FROM onboarding_answers WHERE email = ? COLLATE NOCASE`,
		[normalized],
	);
	await dbRun(db, `DELETE FROM members WHERE email = ? COLLATE NOCASE`, [
		normalized,
	]);
	await dbRun(db, `DELETE FROM member_visits WHERE email = ? COLLATE NOCASE`, [
		normalized,
	]);
	await dbRun(db, `DELETE FROM member_logins WHERE email = ? COLLATE NOCASE`, [
		normalized,
	]);
}

export async function acceptMemberTerms(
	email: string,
	version: string,
): Promise<void> {
	const normalized = normalizeEmail(email);
	const db = await getDb();
	if (!db) {
		const { memoryAcceptMemberTerms } = await import("#/data/memory");
		memoryAcceptMemberTerms(normalized, version);
		return;
	}
	await ensureHandleAndShareSchema(db);
	await dbRun(
		db,
		`UPDATE members SET terms_version = ? WHERE email = ? COLLATE NOCASE`,
		[version, normalized],
	);
}

export async function recordMemberLogin(email: string): Promise<void> {
	const normalized = normalizeEmail(email);
	const db = await getDb();
	if (!db) {
		const { memoryRecordMemberLogin } = await import("#/data/memory");
		memoryRecordMemberLogin(normalized);
		return;
	}
	await ensureHandleAndShareSchema(db);
	await dbRun(
		db,
		`INSERT INTO member_logins (id, email, logged_at) VALUES (?, ?, ?)`,
		[newId(), normalized, nowIso()],
	);
}
