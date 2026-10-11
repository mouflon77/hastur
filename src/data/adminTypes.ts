/** Admin roles + future permission checkboxes. */

export type AdminRole = "super" | "admin" | "advisor";

/** Signed-in person. Members can view coins and the board. They cannot match. */
export type SessionRole = AdminRole | "member";

/** Granular flags — stored now, enforced gradually. */
export type AdminPermissionKey =
	| "settings"
	| "match_lab"
	| "lifecycle"
	| "tiktok_status"
	| "chain_pass"
	| "manage_admins";

export const ADMIN_PERMISSION_KEYS: AdminPermissionKey[] = [
	"settings",
	"match_lab",
	"lifecycle",
	"tiktok_status",
	"chain_pass",
	"manage_admins",
];

export const ADMIN_PERMISSION_LABELS: Record<AdminPermissionKey, string> = {
	settings: "Lifecycle settings",
	match_lab: "Match lab",
	lifecycle: "Lifecycle tools",
	tiktok_status: "TikTok API status",
	chain_pass: "Run chain pass",
	manage_admins: "Manage admin users",
};

export type AdminPermissions = Record<AdminPermissionKey, boolean>;

export type AdminUser = {
	id: string;
	email: string;
	role: AdminRole;
	permissions: AdminPermissions;
	created_at: string;
	updated_at: string;
	created_by: string | null;
	/** True once this person has chosen their own password. */
	has_password: boolean;
	/** Public handle. Null until they choose one that is not an email. */
	name: string | null;
	/** True when this row is the env SUPER_ADMIN_EMAIL bootstrap (may not be in DB). */
	from_env?: boolean;
};

export type AdminSession = {
	email: string;
	role: SessionRole;
	permissions: AdminPermissions;
	/** False until they replace the shared password with their own. */
	has_password: boolean;
	/** Public handle. Missing or email-shaped names must be replaced on the next sign-in. */
	name: string | null;
	/** True once a member has answered every onboarding question. Admins skip this. */
	onboarded: boolean;
	/** Set when an admin revoked this member's handle. Cleared once they choose another. */
	handleRevoked?: boolean;
	/** Members only. True once they have accepted the current terms version. */
	termsCurrent?: boolean;
};

export function asAdminRole(role: string | null | undefined): AdminRole {
	if (role === "super") return "super";
	if (role === "advisor") return "advisor";
	return "admin";
}

/** Advisors can open onboarding and generate or copy invite codes. */
export function isAdvisorRole(role: SessionRole | null | undefined): boolean {
	return role === "advisor";
}

export function isFullAdminRole(role: SessionRole | null | undefined): boolean {
	return role === "super" || role === "admin";
}

export function defaultPermissions(role: AdminRole): AdminPermissions {
	const blank = Object.fromEntries(
		ADMIN_PERMISSION_KEYS.map((k) => [k, false]),
	) as AdminPermissions;
	if (role === "advisor") return blank;
	const all = Object.fromEntries(
		ADMIN_PERMISSION_KEYS.map((k) => [k, true]),
	) as AdminPermissions;
	if (role === "super") return all;
	return { ...all, manage_admins: false };
}

export function parsePermissions(
	raw: unknown,
	role: AdminRole,
): AdminPermissions {
	if (role === "advisor") return defaultPermissions("advisor");
	const base = defaultPermissions(role);
	if (!raw || typeof raw !== "object") return base;
	const obj = raw as Record<string, unknown>;
	for (const key of ADMIN_PERMISSION_KEYS) {
		if (typeof obj[key] === "boolean") base[key] = obj[key];
	}
	if (role === "super") base.manage_admins = true;
	return base;
}

export function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}
