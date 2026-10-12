/** Hastur sign-in code email. */

import {
	esc,
	hasturTextFooter,
	renderHasturEmail,
} from "#/server/email/layout";

export type LoginCodeEmail = {
	email: string;
	code: string;
	/** Absolute /login URL that already carries the email and code. */
	signInUrl: string;
	origin: string;
	inviteCode?: string;
};

/** 12345678 → 1234 5678. The sign-in form ignores the space. */
export function displayLoginCode(code: string): string {
	const digits = code.replace(/\s/g, "");
	if (digits.length !== 8) return digits;
	return `${digits.slice(0, 4)} ${digits.slice(4)}`;
}

export function loginCodeLink(
	origin: string,
	email: string,
	code: string,
	inviteCode?: string,
): string {
	const url = new URL("/login", origin);
	url.searchParams.set("email", email);
	url.searchParams.set("code", code.replace(/\s/g, ""));
	const invite = inviteCode?.trim();
	if (invite) url.searchParams.set("invite", invite);
	return url.href;
}

export function renderLoginCodeEmail(input: LoginCodeEmail): {
	html: string;
	text: string;
} {
	const code = displayLoginCode(input.code);
	const html = renderHasturEmail({
		pageTitle: "Your hastur sign-in code",
		eyebrow: "Sign-in code",
		heading: "Your code is ready",
		ledeHtml:
			"Select the numbers below to copy them. The space in the middle does not matter. This code expires in 10 minutes and works once.",
		mainHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="background:#090a0f;border:2px solid #fbca37;border-radius:16px;padding:22px 12px 18px;">
                    <p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:40px;line-height:1.1;font-weight:700;letter-spacing:6px;color:#fbca37;">${esc(code)}</p>
                    <p style="margin:10px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#9e8e7c;">Select to copy</p>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px;">
                <tr>
                  <td align="center">
                    <a href="${esc(input.signInUrl)}" style="display:inline-block;background:#fbca37;color:#090a0f;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;text-decoration:none;border-radius:999px;padding:14px 28px;">Sign in to hastur</a>
                  </td>
                </tr>
              </table>
              <p style="margin:18px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#c9c2b0;text-align:center;">The button uses this code and opens hastur already signed in.</p>`,
		recipient: input.email,
		origin: input.origin,
		footnote: "If you did not ask for this code, you can ignore this email.",
	});

	const text = [
		`Your hastur sign-in code is ${code}.`,
		"",
		"Select the code to copy it. The space does not matter.",
		"It expires in 10 minutes and works once.",
		"",
		"Or open this link. It uses the code and signs you in:",
		input.signInUrl,
		"",
		hasturTextFooter(
			input.origin,
			input.email,
			"If you did not ask for this, you can ignore the email.",
		),
	].join("\n");

	return { html, text };
}
