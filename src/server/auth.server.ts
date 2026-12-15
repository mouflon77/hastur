/**
 * Admin auth helpers — server-only.
 * Client code must only import createServerFn wrappers from `#/server/auth`.
 */

import {
	ADMIN_PERMISSION_KEYS,
	type AdminPermissions,
	type AdminRole,
	type AdminSession,
	normalizeEmail,
	type SessionRole,
} from "#/data/adminTypes";
import {
	decideAccessRequest,
	findAccessRequest,
	listAccessRequests,
	submitAccessRequest,
} from "#/data/queries/accessRequests";
import {
	canManageAdmins,
	clearPasswordHash,
	consumePasswordReset,
	createPasswordReset,
	deleteAdmin,
	findAdminByEmail,
	findAdminByName,
	listAdmins,
	passwordHashForEmail,
	savePasswordHash,
	updateAdminName,
	upsertAdmin,
} from "#/data/queries/admins";
import {
	assertInviteAvailable,
	claimInviteCode,
	createInviteBatch,
	listInviteCodes,
} from "#/data/queries/invites";
import {
	bumpLoginCodeAttempt,
	deleteLoginCode,
	insertLoginCode,
	LOGIN_CODE_MAX_ATTEMPTS,
	loginCodesFor,
	loginCodeSendBlocked,
} from "#/data/queries/loginCodes";
import {
	acceptMemberTerms,
	addMember,
	findMemberByEmail,
	findMemberByName,
	isHandleRevoked,
	recordMemberLogin,
	revokeMemberHandle,
	updateMemberName,
} from "#/data/queries/members";
import {
	answersForEmail,
	onboardingCounts,
	upsertOnboardingAnswer,
} from "#/data/queries/onboarding";
import {
	isOnboardingComplete,
	type OnboardingAnswers,
	type OnboardingQuestionStats,
	onboardingOption,
	onboardingStats,
} from "#/lib/onboarding";
import { isAcceptableHandle, parseProfileName } from "#/lib/profileName";
import { TERMS_VERSION } from "#/lib/terms";
import { getServerEnv } from "#/server/env.server";
import {
	assertPasswordLength,
	hashPassword,
	verifyPassword,
} from "#/server/password.server";
import {
	clearAdminSession,
	issueAdminSession,
	readAdminSession,
	sessionFromAdmin,
} from "#/server/session.server";

async function adminPasswordConfigured(): Promise<boolean> {
	return Boolean(await getServerEnv("ADMIN_PASSWORD"));
}

async function passwordMatches(input: string): Promise<boolean> {
	const expected = (await getServerEnv("ADMIN_PASSWORD")) ?? "";
	if (!expected) return false;
	if (input.length !== expected.length) return false;
	let out = 0;
	for (let i = 0; i < input.length; i++) {
		out |= input.charCodeAt(i) ^ expected.charCodeAt(i);
	}
	return out === 0;
}

/** Super, admin, or advisor. Advisors stay out of requireAdminSession. */
export async function requireStaffSession(): Promise<AdminSession> {
	const session = await readAdminSession();
	if (!session) throw new Error("Unauthorized");
	const admin = await findAdminByEmail(session.email);
	if (!admin) {
		if (session.role === "member") throw new Error("Unauthorized");
		clearAdminSession();
		throw new Error("Unauthorized");
	}
	const hash = await passwordHashForEmail(admin.email);
	const next = await applyOnboarding(
		sessionFromAdmin({
			...admin,
			has_password: Boolean(hash?.startsWith("pbkdf2:")),
		}),
	);
	// Cookie can still say member/advisor after a promotion — refresh it.
	if (
		session.role !== next.role ||
		session.name !== next.name ||
		JSON.stringify(session.permissions) !== JSON.stringify(next.permissions)
	) {
		await issueAdminSession(next);
	}
	return next;
}

export async function requireAdminSession(): Promise<AdminSession> {
	const session = await requireStaffSession();
	if (session.role !== "super" && session.role !== "admin") {
		throw new Error("Unauthorized");
	}
	return session;
}

/** Admin or whitelisted member. */
export async function requireSignedInSession(): Promise<AdminSession> {
	const session = await getAdminSession();
	if (!session) throw new Error("Unauthorized");
	return session;
}

export async function requireSuperSession(): Promise<AdminSession> {
	const session = await requireAdminSession();
	if (!canManageAdmins(session)) {
		throw new Error("Forbidden — super admin required");
	}
	return session;
}

export async function getAdminSession(): Promise<AdminSession | null> {
	const session = await readAdminSession();
	if (!session) return null;
	const admin = await findAdminByEmail(session.email);
	if (admin) {
		const hash = await passwordHashForEmail(admin.email);
		const next = await applyOnboarding(
			sessionFromAdmin({
				...admin,
				has_password: Boolean(hash?.startsWith("pbkdf2:")),
			}),
		);
		if (
			session.role !== next.role ||
			session.name !== next.name ||
			JSON.stringify(session.permissions) !== JSON.stringify(next.permissions)
		) {
			await issueAdminSession(next);
		}
		return next;
	}
	if (session.role !== "member") {
		clearAdminSession();
		return null;
	}
	const member = await findMemberByEmail(session.email);
	if (!member) {
		clearAdminSession();
		return null;
	}
	const name = isAcceptableHandle(member.name, member.email)
		? member.name
		: null;
	return applyOnboarding({
		...session,
		name,
		handleRevoked: Boolean(member.handleRevoked) && !name,
		termsCurrent: member.termsVersion === TERMS_VERSION,
	});
}

export async function acceptCurrentTerms(): Promise<AdminSession> {
	const session = await requireSignedInSession();
	if (session.role !== "member") return { ...session, termsCurrent: true };
	await acceptMemberTerms(session.email, TERMS_VERSION);
	return { ...session, termsCurrent: true };
}

async function applyOnboarding(session: AdminSession): Promise<AdminSession> {
	const answers = await answersForEmail(session.email);
	return { ...session, onboarded: isOnboardingComplete(answers) };
}

function memberSession(
	email: string,
	name: string | null,
	onboarded: boolean,
	handleRevoked = false,
): AdminSession {
	const permissions = Object.fromEntries(
		ADMIN_PERMISSION_KEYS.map((key) => [key, false]),
	) as AdminPermissions;
	return {
		email,
		role: "member",
		permissions,
		has_password: false,
		name,
		onboarded,
		handleRevoked,
	};
}

export async function setProfileName(raw: string): Promise<AdminSession> {
	const session = await requireSignedInSession();
	const name = parseProfileName(raw);
	if (name.toLowerCase() === session.name?.toLowerCase()) return session;
	if (
		session.role === "member" &&
		isAcceptableHandle(session.name, session.email)
	) {
		throw new Error("A handle can only be chosen once");
	}
	if (await isHandleRevoked(name)) {
		throw new Error("That handle is not available");
	}
	const memberTaken = await findMemberByName(name);
	if (memberTaken && memberTaken.email !== session.email) {
		throw new Error("That handle is already taken");
	}
	const adminTaken = await findAdminByName(name);
	if (adminTaken && adminTaken.email !== session.email) {
		throw new Error("That handle is already taken");
	}
	if (session.role === "member") {
		await updateMemberName(session.email, name);
		const next = memberSession(session.email, name, session.onboarded, false);
		await issueAdminSession(next);
		return next;
	}
	await updateAdminName(session.email, name);
	const admin = await findAdminByEmail(session.email);
	if (!admin) throw new Error("Account not found");
	const next = sessionFromAdmin({
		...admin,
		has_password: session.has_password,
		name,
	});
	await issueAdminSession(next);
	return applyOnboarding(next);
}

export async function getMyOnboarding(): Promise<OnboardingAnswers> {
	const session = await requireSignedInSession();
	return answersForEmail(session.email);
}

export async function saveOnboardingAnswer(input: {
	questionId: string;
	optionId: string;
}): Promise<AdminSession> {
	const session = await requireSignedInSession();
	const choice = onboardingOption(input.questionId, input.optionId);
	await upsertOnboardingAnswer(
		session.email,
		choice.questionId,
		choice.optionId,
	);
	const next = await applyOnboarding(session);
	await issueAdminSession(next);
	return next;
}

export async function listInvitesForAdmin() {
	await requireStaffSession();
	return listInviteCodes();
}

export async function generateInvitesForAdmin() {
	const session = await requireStaffSession();
	await createInviteBatch(session.email);
	return listInviteCodes();
}

export async function markInviteCopiedForAdmin(id: string) {
	await requireStaffSession();
	const { markInviteCopied } = await import("#/data/queries/invites");
	return markInviteCopied(id);
}

export async function onboardingStatsForAdmin(): Promise<
	OnboardingQuestionStats[]
> {
	await requireStaffSession();
	const rows = await onboardingCounts();
	return onboardingStats(
		rows.map((row) => ({
			question_id: row.question_id,
			option_id: row.option_id,
			count: Number(row.count) || 0,
		})),
	);
}

export async function audienceStatsForAdmin() {
	await requireStaffSession();
	const { audienceSnapshot } = await import("#/data/queries/visits");
	return audienceSnapshot();
}

export async function recordReturnVisits(days: string[]) {
	const session = await requireSignedInSession();
	const { recordMemberVisits } = await import("#/data/queries/visits");
	await recordMemberVisits(session.email, days);
	return { ok: true as const };
}

async function accessRole(email: string): Promise<SessionRole | null> {
	const admin = await findAdminByEmail(email);
	if (admin) return admin.role;
	const member = await findMemberByEmail(email);
	if (member) return "member";
	return null;
}

function randomLoginCode(): string {
	const digits: string[] = [];
	while (digits.length < 8) {
		const buf = new Uint8Array(16);
		crypto.getRandomValues(buf);
		for (const byte of buf) {
			if (digits.length === 8) break;
			if (byte >= 250) continue;
			digits.push(String(byte % 10));
		}
	}
	return digits.join("");
}

async function hashLoginCode(email: string, code: string): Promise<string> {
	const pepper =
		(await getServerEnv("ADMIN_SESSION_SECRET")) ||
		(await getServerEnv("ADMIN_PASSWORD")) ||
		"hastur-dev-insecure-session";
	const data = new TextEncoder().encode(`${pepper}:${email}:${code}`);
	const digest = await crypto.subtle.digest("SHA-256", data);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

function hashesMatch(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let out = 0;
	for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return out === 0;
}

/** Existing accounts sign in with email. New accounts also need an unused invite code. */
export async function requestLoginCode(
	email: string,
	inviteCode?: string,
): Promise<{ ok: true }> {
	const key = await getServerEnv("RESEND_API_KEY");
	const from = await getServerEnv("RESEND_FROM");
	if (!key || !from) throw new Error("Sign-in email is not set up yet");
	const normalized = normalizeEmail(email);
	if (!(await accessRole(normalized))) {
		await assertInviteAvailable(inviteCode ?? "");
	}
	if (await loginCodeSendBlocked(normalized)) return { ok: true };
	const code = randomLoginCode();
	const codeId = await insertLoginCode(
		normalized,
		await hashLoginCode(normalized, code),
	);
	try {
		const { sendLoginCodeEmail } = await import("#/server/resend.server");
		await sendLoginCodeEmail(normalized, code, inviteCode);
	} catch (err) {
		await deleteLoginCode(codeId);
		throw err;
	}
	return { ok: true };
}

export async function verifyLoginCode(input: {
	email: string;
	code: string;
	inviteCode?: string;
}): Promise<AdminSession> {
	const normalized = normalizeEmail(input.email);
	const code = input.code.replace(/\s/g, "");
	const rows = await loginCodesFor(normalized);
	if (!rows.length) throw new Error("That code is wrong");
	const actual = await hashLoginCode(normalized, code);
	const match = rows.find(
		(row) =>
			row.attempts < LOGIN_CODE_MAX_ATTEMPTS &&
			hashesMatch(row.code_hash, actual),
	);
	if (!match) {
		const newest = rows[0]!;
		const attempts = await bumpLoginCodeAttempt(newest.id);
		if (attempts >= LOGIN_CODE_MAX_ATTEMPTS) await deleteLoginCode(newest.id);
		throw new Error("That code is wrong");
	}
	const used = match;
	let role = await accessRole(normalized);
	if (!role) {
		await claimInviteCode(input.inviteCode ?? "", normalized);
		await addMember(normalized, "signup");
		role = "member";
	}
	await deleteLoginCode(used.id);
	if (role === "member") {
		const member = await findMemberByEmail(normalized);
		const name = isAcceptableHandle(member?.name, normalized)
			? (member?.name ?? null)
			: null;
		const session = await applyOnboarding(
			memberSession(
				normalized,
				name,
				false,
				Boolean(member?.handleRevoked) && !name,
			),
		);
		session.termsCurrent = member?.termsVersion === TERMS_VERSION;
		await recordMemberLogin(normalized);
		await issueAdminSession(session);
		return session;
	}
	const admin = await findAdminByEmail(normalized);
	if (!admin) throw new Error("That code is wrong");
	const session = await applyOnboarding(sessionFromAdmin(admin!));
	await issueAdminSession(session);
	return session;
}

export async function loginAdmin(input: {
	email: string;
	password: string;
}): Promise<AdminSession> {
	const admin = await findAdminByEmail(input.email);
	if (!admin) throw new Error("Invalid email or password");
	const hash = await passwordHashForEmail(admin.email);
	if (hash?.startsWith("pending:")) {
		throw new Error("Use the set-password link from an admin");
	}
	if (hash) {
		if (!(await verifyPassword(input.password, hash))) {
			throw new Error("Invalid email or password");
		}
		const session = sessionFromAdmin({ ...admin, has_password: true });
		await issueAdminSession(session);
		return session;
	}
	if (!(await adminPasswordConfigured())) {
		throw new Error(
			"No password on this email yet. Ask an admin for a set-password link.",
		);
	}
	if (!(await passwordMatches(input.password))) {
		throw new Error("Invalid email or password");
	}
	const session = sessionFromAdmin({ ...admin, has_password: false });
	await issueAdminSession(session);
	return session;
}

export async function setOwnPassword(input: {
	currentPassword: string;
	nextPassword: string;
}): Promise<AdminSession> {
	const session = await requireAdminSession();
	const admin = await findAdminByEmail(session.email);
	if (!admin) throw new Error("Unauthorized");
	const hash = await passwordHashForEmail(admin.email);
	const currentOk = hash
		? await verifyPassword(input.currentPassword, hash)
		: await passwordMatches(input.currentPassword);
	if (!currentOk) throw new Error("Current password is wrong");
	assertPasswordLength(input.nextPassword);
	await savePasswordHash(admin.email, await hashPassword(input.nextPassword));
	const next = sessionFromAdmin({ ...admin, has_password: true });
	await issueAdminSession(next);
	return next;
}

export async function setPasswordFromReset(input: {
	token: string;
	password: string;
}): Promise<AdminSession> {
	assertPasswordLength(input.password);
	const email = await consumePasswordReset(input.token);
	if (!email) throw new Error("This reset link is invalid or expired");
	const admin = await findAdminByEmail(email);
	if (!admin) throw new Error("Email is not on the allowlist");
	await savePasswordHash(email, await hashPassword(input.password));
	const session = sessionFromAdmin({ ...admin, has_password: true });
	await issueAdminSession(session);
	return session;
}

export async function resetLinkForSuper(
	email: string,
): Promise<{ token: string }> {
	await requireSuperSession();
	const admin = await findAdminByEmail(email);
	if (!admin) throw new Error("Email is not on the allowlist");
	await clearPasswordHash(admin.email);
	const token = await createPasswordReset(admin.email);
	return { token };
}

export async function logoutAdmin(): Promise<void> {
	clearAdminSession();
}

export async function listAdminsForSuper(): Promise<
	Awaited<ReturnType<typeof listAdmins>>
> {
	await requireSuperSession();
	return listAdmins();
}

export async function upsertAdminForSuper(input: {
	email: string;
	role: AdminRole;
	permissions?: Partial<AdminPermissions>;
}) {
	const actor = await requireSuperSession();
	const permissions = sanitizePermissions(input.role, input.permissions);
	return upsertAdmin({
		email: input.email,
		role: input.role,
		permissions,
		createdBy: actor.email,
	});
}

export async function requestEarlyAccess(input: {
	email: string;
	pumpfun_url?: string | null;
	fomo_url?: string | null;
	pons_url?: string | null;
}): Promise<{ ok: true }> {
	const { parseProfileLinksInput } = await import("#/lib/profileLinks");
	const normalized = normalizeEmail(input.email);
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
		throw new Error("Enter a valid email");
	}
	const profiles = parseProfileLinksInput(input);
	if (
		(await findAdminByEmail(normalized)) ||
		(await findMemberByEmail(normalized))
	) {
		throw new Error("You already have access. Sign in with this email.");
	}
	const existing = await findAccessRequest(normalized);
	if (existing?.status === "approved") {
		throw new Error("You already have access. Sign in with this email.");
	}
	await submitAccessRequest(normalized, profiles);
	return { ok: true };
}

export async function listAccessRequestsForAdmin() {
	await requireAdminSession();
	return listAccessRequests();
}

export async function decideEarlyAccess(
	email: string,
	decision: "approved" | "declined",
) {
	const actor = await requireAdminSession();
	const request = await findAccessRequest(email);
	if (!request) throw new Error("That request was not found");
	if (decision === "declined") {
		if (request.status === "approved") {
			throw new Error("Remove them from Members to take access away");
		}
		await decideAccessRequest(email, "declined", actor.email);
		return listAccessRequests();
	}
	if (!(await findMemberByEmail(email))) {
		await addMemberForSuper(email);
	}
	await decideAccessRequest(email, "approved", actor.email);
	return listAccessRequests();
}

export async function listMembersForSuper() {
	await requireAdminSession();
	const { listMembers } = await import("#/data/queries/members");
	return listMembers();
}

export async function addMemberForSuper(email: string) {
	const actor = await requireAdminSession();
	const { addMember, deleteMember } = await import("#/data/queries/members");
	if (await findAdminByEmail(email)) {
		throw new Error("That email is already an admin");
	}
	if (await findMemberByEmail(email)) {
		throw new Error("That person is already a member");
	}
	const member = await addMember(email, actor.email);
	try {
		const { sendEarlyAccessEmail } = await import("#/server/resend.server");
		await sendEarlyAccessEmail(member.email);
	} catch (err) {
		await deleteMember(member.email);
		throw err;
	}
	return member;
}

export async function setMemberHandleForAdmin(email: string, raw: string) {
	await requireAdminSession();
	const name = parseProfileName(raw);
	const member = await findMemberByEmail(email);
	if (!member) throw new Error("Member not found");
	if (member.name?.toLowerCase() === name.toLowerCase())
		return listMembersForSuper();
	if (await isHandleRevoked(name))
		throw new Error("That handle is not available");
	const memberTaken = await findMemberByName(name);
	if (memberTaken && memberTaken.email !== member.email) {
		throw new Error("That handle is already taken");
	}
	const adminTaken = await findAdminByName(name);
	if (adminTaken) throw new Error("That handle is already taken");
	await updateMemberName(member.email, name);
	return listMembersForSuper();
}

export async function revokeMemberHandleForAdmin(email: string) {
	const actor = await requireAdminSession();
	await revokeMemberHandle(email, actor.email);
	return listMembersForSuper();
}

export async function deleteMemberForSuper(email: string) {
	await requireAdminSession();
	const { deleteMember } = await import("#/data/queries/members");
	await deleteMember(email);
}

export async function deleteAdminForSuper(email: string) {
	const actor = await requireSuperSession();
	if (normalizeEmail(email) === actor.email) {
		throw new Error("Cannot remove your own admin access");
	}
	await deleteAdmin(email);
}

function sanitizePermissions(
	role: AdminRole,
	patch?: Partial<AdminPermissions>,
): Partial<AdminPermissions> {
	const out: Partial<AdminPermissions> = {};
	if (!patch) return out;
	for (const key of ADMIN_PERMISSION_KEYS) {
		if (typeof patch[key] === "boolean") out[key] = patch[key];
	}
	if (role === "super") out.manage_admins = true;
	if (role === "advisor") return {};
	return out;
}
