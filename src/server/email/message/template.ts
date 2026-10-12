/** Hastur admin message email. Same chrome as the sign-in code. */

import {
	esc,
	hasturTextFooter,
	renderHasturEmail,
	textToHtml,
} from "#/server/email/layout";

export type MessageEmail = {
	title: string;
	body: string;
	openUrl: string;
	recipient: string;
	origin: string;
};

export function renderMessageEmail(input: MessageEmail): {
	html: string;
	text: string;
} {
	const html = renderHasturEmail({
		pageTitle: input.title,
		eyebrow: "Message",
		heading: input.title,
		ledeHtml: textToHtml(input.body),
		mainHtml: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">
                <tr>
                  <td align="center">
                    <a href="${esc(input.openUrl)}" style="display:inline-block;background:#fbca37;color:#090a0f;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:700;text-decoration:none;border-radius:999px;padding:14px 28px;">Open hastur</a>
                  </td>
                </tr>
              </table>`,
		recipient: input.recipient,
		origin: input.origin,
		footnote: "This is a message from hastur.",
	});

	const text = [
		input.title,
		"",
		input.body,
		"",
		"Open hastur:",
		input.openUrl,
		"",
		hasturTextFooter(
			input.origin,
			input.recipient,
			"This is a message from hastur.",
		),
	].join("\n");

	return { html, text };
}
