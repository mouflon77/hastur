/** Publish hastur email designs into Resend and keep them in a hastur folder. */

import { renderLoginCodeEmail } from "#/server/email/login-code/template";
import { renderMessageEmail } from "#/server/email/message/template";

export const SIGN_IN_TEMPLATE_ALIAS = "hastur-sign-in-code";
export const MESSAGE_TEMPLATE_ALIAS = "hastur-message";

type TemplateVariable = {
	key: string;
	type: "string";
	fallback_value?: string;
};

type TemplateSpec = {
	name: string;
	alias: string;
	subject: string;
	html: string;
	variables: TemplateVariable[];
};

export type HasturTemplateSync = {
	folder: string;
	templates: Array<{ alias: string; id: string }>;
};

const FOLDER_PATHS = ["/template-folders", "/templates/folders", "/folders"];

function specs(): TemplateSpec[] {
	const origin = "{{{ORIGIN}}}";
	const signIn = renderLoginCodeEmail({
		email: "{{{RECIPIENT}}}",
		code: "{{{CODE}}}",
		signInUrl: "{{{SIGN_IN_URL}}}",
		origin,
	});
	const message = renderMessageEmail({
		title: "{{{TITLE}}}",
		body: "{{{BODY}}}",
		openUrl: "{{{OPEN_URL}}}",
		recipient: "{{{RECIPIENT}}}",
		origin,
	});
	return [
		{
			name: "hastur · Sign-in code",
			alias: SIGN_IN_TEMPLATE_ALIAS,
			subject: "Your hastur sign-in code",
			html: signIn.html,
			variables: [
				{ key: "CODE", type: "string" },
				{ key: "SIGN_IN_URL", type: "string" },
				{
					key: "RECIPIENT",
					type: "string",
					fallback_value: "member@example.com",
				},
				{ key: "ORIGIN", type: "string", fallback_value: "https://hastur.io" },
			],
		},
		{
			name: "hastur · Message",
			alias: MESSAGE_TEMPLATE_ALIAS,
			subject: "A note from hastur",
			html: message.html,
			variables: [
				{ key: "TITLE", type: "string", fallback_value: "A note from hastur" },
				{
					key: "BODY",
					type: "string",
					fallback_value: "The board has a new note for you.",
				},
				{
					key: "OPEN_URL",
					type: "string",
					fallback_value: "https://hastur.io/pulse",
				},
				{
					key: "RECIPIENT",
					type: "string",
					fallback_value: "member@example.com",
				},
				{ key: "ORIGIN", type: "string", fallback_value: "https://hastur.io" },
			],
		},
	];
}

async function resend(
	key: string,
	path: string,
	method: string,
	body?: unknown,
): Promise<{ status: number; json: unknown }> {
	const response = await fetch(`https://api.resend.com${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${key}`,
			"Content-Type": "application/json",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(15000),
	});
	let json: unknown = null;
	try {
		json = await response.json();
	} catch {
		json = null;
	}
	return { status: response.status, json };
}

function failure(json: unknown, status: number, action: string): Error {
	let message = "";
	if (json && typeof json === "object" && "message" in json) {
		const value = (json as { message?: unknown }).message;
		if (typeof value === "string") message = ` ${value.slice(0, 160)}`;
	}
	return new Error(`${action} (${status})${message}`);
}

function readId(json: unknown): string | null {
	if (!json || typeof json !== "object") return null;
	const id = (json as { id?: unknown }).id;
	if (typeof id === "string" && id.length > 0) return id;
	const data = (json as { data?: unknown }).data;
	if (data && typeof data === "object") {
		const nested = (data as { id?: unknown }).id;
		if (typeof nested === "string" && nested.length > 0) return nested;
	}
	return null;
}

function readRows(json: unknown): Array<Record<string, unknown>> {
	if (!json || typeof json !== "object") return [];
	const data = (json as { data?: unknown }).data;
	if (!Array.isArray(data)) return [];
	return data.filter(
		(row): row is Record<string, unknown> =>
			Boolean(row) && typeof row === "object",
	);
}

async function ensureFolder(
	key: string,
): Promise<{ id: string | null; note: string }> {
	for (const path of FOLDER_PATHS) {
		const listed = await resend(key, path, "GET");
		if (listed.status !== 404 && listed.status !== 405 && listed.status >= 200 && listed.status < 300) {
			const existing = readRows(listed.json).find(
				(row) => String(row.name ?? "").toLowerCase() === "hastur",
			);
			const existingId = existing ? readId(existing) : null;
			if (existingId) return { id: existingId, note: "hastur" };
		}
		if (listed.status === 404) continue;
		const created = await resend(key, path, "POST", { name: "hastur" });
		const createdId = readId(created.json);
		if (created.status >= 200 && created.status < 300 && createdId) {
			return { id: createdId, note: "hastur" };
		}
		if (created.status !== 404 && created.status !== 405) {
			return { id: null, note: `folder-${created.status}` };
		}
	}
	return { id: null, note: "folder-api-missing" };
}

export async function syncHasturTemplates(
	key: string,
): Promise<HasturTemplateSync> {
	const listed = await resend(key, "/templates?limit=100", "GET");
	if (listed.status < 200 || listed.status >= 300) {
		throw failure(
			listed.json,
			listed.status,
			"Could not list Resend templates",
		);
	}
	const rows = readRows(listed.json);
	const existing = new Map<string, string>();
	for (const row of rows) {
		const alias = typeof row.alias === "string" ? row.alias : "";
		const id = readId(row);
		if (alias && id) existing.set(alias, id);
	}

	const templates: Array<{ alias: string; id: string }> = [];
	const pending = specs().filter((spec) => {
		const id = existing.get(spec.alias);
		const row = rows.find((item) => item.alias === spec.alias);
		if (id && row?.status === "published") {
			templates.push({ alias: spec.alias, id });
			return false;
		}
		return true;
	});
	if (!pending.length) return { folder: "ready", templates };

	const folder = await ensureFolder(key);
	for (const spec of pending) {
		const payload = {
			name: spec.name,
			alias: spec.alias,
			subject: spec.subject,
			html: spec.html,
			variables: spec.variables,
			...(folder.id ? { folder_id: folder.id } : {}),
		};
		let id = existing.get(spec.alias) ?? null;
		if (!id) {
			let created = await resend(key, "/templates", "POST", payload);
			if (folder.id && (created.status < 200 || created.status >= 300)) {
				const { folder_id: _folder, ...withoutFolder } = payload;
				created = await resend(key, "/templates", "POST", withoutFolder);
			}
			id = readId(created.json);
			if (!id || created.status < 200 || created.status >= 300) {
				throw failure(
					created.json,
					created.status,
					`Could not create the ${spec.alias} template`,
				);
			}
		} else {
			const { alias: _alias, ...update } = payload;
			let updated = await resend(key, `/templates/${id}`, "PATCH", update);
			if (folder.id && (updated.status < 200 || updated.status >= 300)) {
				const { folder_id: _folder, ...withoutFolder } = update;
				updated = await resend(key, `/templates/${id}`, "PATCH", withoutFolder);
			}
			if (updated.status < 200 || updated.status >= 300) {
				throw failure(
					updated.json,
					updated.status,
					`Could not update the ${spec.alias} template`,
				);
			}
		}
		const published = await resend(key, `/templates/${id}/publish`, "POST");
		if (published.status < 200 || published.status >= 300) {
			throw failure(
				published.json,
				published.status,
				`Could not publish the ${spec.alias} template`,
			);
		}
		templates.push({ alias: spec.alias, id });
	}
	return { folder: folder.note, templates };
}
