import { getRequest } from "@tanstack/react-start/server";
import { esc, textToHtml } from "#/server/email/layout";
import {
	loginCodeLink,
	renderLoginCodeEmail,
} from "#/server/email/login-code/template";
import { renderMessageEmail } from "#/server/email/message/template";
import {
	type HasturTemplateSync,
	MESSAGE_TEMPLATE_ALIAS,
	syncHasturTemplates,
} from "#/server/email/resendSync";
import { getServerEnv } from "#/server/env.server";

function appOrigin(): string {
	try {
		return new URL(getRequest().url).origin;
	} catch {
		return "https://hastur.io";
	}
}

function signInUrl(): string {
	return new URL("/login", appOrigin()).href;
}

/** Send one sign-in code. The code is not logged. */
export async function sendLoginCodeEmail(
	email: string,
	code: string,
	inviteCode?: string,
): Promise<void> {
	const key = await getServerEnv("RESEND_API_KEY");
	const from = await getServerEnv("RESEND_FROM");
	if (!key || !from) {
		throw new Error("Sign-in email is not set up yet");
	}
	const origin = appOrigin();
	await ensureHasturTemplates();
	const message = renderLoginCodeEmail({
		email,
		code,
		inviteCode,
		origin,
		signInUrl: loginCodeLink(origin, email, code, inviteCode),
	});
	const res = await fetch("https://api.resend.com/emails", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${key}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			from,
			to: [email],
			subject: "Your hastur sign-in code",
			text: message.text,
			html: message.html,
		}),
		signal: AbortSignal.timeout(12000),
	});
	if (!res.ok) {
		let detail = "";
		try {
			const body = (await res.json()) as { message?: string };
			if (typeof body.message === "string") detail = body.message;
		} catch {
			/* Resend sometimes returns an empty body */
		}
		console.error("[resend] send failed", res.status, detail);
		throw new Error("Could not send the sign-in code");
	}
}

/** Tell a person an admin just gave them early access. */
export async function sendEarlyAccessEmail(email: string): Promise<void> {
	const key = await getServerEnv("RESEND_API_KEY");
	const from = await getServerEnv("RESEND_FROM");
	if (!key || !from) {
		throw new Error("Sign-in email is not set up yet");
	}
	const url = signInUrl();
	const res = await fetch("https://api.resend.com/emails", {
		method: "POST",
		headers: {
			Authorization: `Bearer ${key}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			from,
			to: [email],
			subject: "You have early access to Hastur",
			text: [
				"You have early access to Hastur.",
				"",
				"Sign in with this email address:",
				url,
				"",
				"We'll email you a one-time code. Then you'll choose a name and answer a few short questions.",
				"",
				"If you weren't expecting this, you can ignore this email.",
			].join("\n"),
		}),
		signal: AbortSignal.timeout(12000),
	});
	if (!res.ok) {
		let detail = "";
		try {
			const body = (await res.json()) as { message?: string };
			if (typeof body.message === "string") detail = body.message;
		} catch {
			/* Resend sometimes returns an empty body */
		}
		console.error("[resend] early access send failed", res.status, detail);
		throw new Error("Could not send the early access email");
	}
}

let syncedTemplates: HasturTemplateSync | null = null;
let syncingTemplates: Promise<HasturTemplateSync | null> | null = null;

/** Publish the sign-in and message designs into Resend. Failures stay off the send path. */
export function ensureHasturTemplates(): Promise<HasturTemplateSync | null> {
	if (syncedTemplates) return Promise.resolve(syncedTemplates);
	if (!syncingTemplates) {
		syncingTemplates = (async () => {
			const key = await getServerEnv("RESEND_API_KEY");
			if (!key) return null;
			const result = await syncHasturTemplates(key);
			syncedTemplates = result;
			if (result.folder !== "ready") {
				console.log(
					"[resend] templates",
					result.folder,
					result.templates.map((template) => template.alias).join(","),
				);
			}
			return result;
		})().catch((error: unknown) => {
			syncingTemplates = null;
			console.error("[resend] template sync failed", error);
			return null;
		});
	}
	return syncingTemplates;
}

/** Email the same notice to people who already received it in the app. */
export async function sendMessageEmails(
	emails: string[],
	title: string,
	body: string,
): Promise<number> {
	const key = await getServerEnv("RESEND_API_KEY");
	const from = await getServerEnv("RESEND_FROM");
	if (!key || !from) throw new Error("Email is not set up yet");
	const unique = [
		...new Set(
			emails
				.map((email) => email.trim().toLowerCase())
				.filter((email) => email.includes("@")),
		),
	];
	if (!unique.length) return 0;
	const origin = appOrigin();
	const openUrl = new URL("/pulse", origin).href;
	const templates = await ensureHasturTemplates();
	const templateId =
		templates?.templates.find(
			(template) => template.alias === MESSAGE_TEMPLATE_ALIAS,
		)?.id ?? null;
	let sent = 0;
	for (let index = 0; index < unique.length; index += 50) {
		const chunk = unique.slice(index, index + 50);
		const usingTemplate = Boolean(templateId);
		const payload = chunk.map((email) =>
			usingTemplate
				? {
						from,
						to: [email],
						subject: title,
						template: {
							id: templateId,
							variables: {
								TITLE: esc(title),
								BODY: textToHtml(body),
								OPEN_URL: openUrl,
								RECIPIENT: esc(email),
								ORIGIN: origin,
							},
						},
					}
				: {
						from,
						to: [email],
						subject: title,
						...renderMessageEmail({
							title,
							body,
							openUrl,
							recipient: email,
							origin,
						}),
					},
		);
		const res = await fetch("https://api.resend.com/emails/batch", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${key}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(payload),
			signal: AbortSignal.timeout(20000),
		});
		if (!res.ok && usingTemplate) {
			const fallback = chunk.map((email) => ({
				from,
				to: [email],
				subject: title,
				...renderMessageEmail({
					title,
					body,
					openUrl,
					recipient: email,
					origin,
				}),
			}));
			const retry = await fetch("https://api.resend.com/emails/batch", {
				method: "POST",
				headers: {
					Authorization: `Bearer ${key}`,
					"Content-Type": "application/json",
				},
				body: JSON.stringify(fallback),
				signal: AbortSignal.timeout(20000),
			});
			if (!retry.ok) {
				console.error("[resend] message send failed", retry.status);
				throw new Error("Could not send the email");
			}
		} else if (!res.ok) {
			console.error("[resend] message send failed", res.status);
			throw new Error("Could not send the email");
		}
		sent += chunk.length;
	}
	return sent;
}
