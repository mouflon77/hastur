/** Shared hastur email chrome. Inline styles only — mail clients drop stylesheets. */

export function esc(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export function textToHtml(value: string): string {
	return esc(value).replace(/\n/g, "<br />");
}

export function hasturLinks(origin: string): Array<readonly [string, string]> {
	const root = origin.replace(/\/$/, "");
	return [
		["FAQ", `${root}/faq`],
		["Privacy", `${root}/privacy`],
		["Terms", `${root}/terms`],
		["Cookies", `${root}/cookies`],
	];
}

export function hasturTextFooter(
	origin: string,
	recipient: string,
	note: string,
): string {
	const links = hasturLinks(origin);
	return [
		...links.map(([label, href]) => `${label} ${href}`),
		"X https://x.com/gethastur",
		"Powered by Frontier Tech Hub https://frontiertechhub.com",
		"",
		`Sent to ${recipient}. ${note}`,
	].join("\n");
}

export function renderHasturEmail(input: {
	pageTitle: string;
	eyebrow: string;
	heading: string;
	ledeHtml: string;
	mainHtml: string;
	recipient: string;
	origin: string;
	footnote: string;
}): string {
	const origin = input.origin.replace(/\/$/, "");
	const logo = `${origin}/brand/hastur-mark.png`;
	const year = new Date().getUTCFullYear();
	const links = hasturLinks(origin);
	const lede = input.ledeHtml
		? `<p style="margin:0 0 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#c9c2b0;">${input.ledeHtml}</p>`
		: "";

	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(input.pageTitle)}</title>
</head>
<body style="margin:0;padding:0;background:#090a0f;color:#e3e1e9;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#090a0f;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
          <tr>
            <td style="padding:8px 8px 28px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="padding-right:10px;vertical-align:middle;">
                    <img src="${esc(logo)}" width="36" height="36" alt="" style="display:block;border:0;width:36px;height:36px;" />
                  </td>
                  <td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:700;letter-spacing:-0.3px;color:#e3e1e9;">
                    hastur
                  </td>
                  <td style="padding-left:8px;vertical-align:middle;">
                    <span style="display:inline-block;border:1px solid rgba(251,202,55,0.5);background:rgba(251,202,55,0.12);color:#fbca37;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.4px;border-radius:999px;padding:2px 8px;">beta</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#12141c;border:1px solid rgba(255,255,255,0.08);border-radius:20px;padding:36px 28px 32px;">
              <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#fbca37;">${esc(input.eyebrow)}</p>
              <h1 style="margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:1.2;font-weight:700;color:#e3e1e9;">${esc(input.heading)}</h1>
              ${lede}
              ${input.mainHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:28px 8px 8px;">
              <p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#9e8e7c;">
                ${links
									.map(
										([label, href]) =>
											`<a href="${esc(href)}" style="color:#c9c2b0;text-decoration:none;">${label}</a>`,
									)
									.join('<span style="color:#3a342c;"> &nbsp;·&nbsp; </span>')}
                <span style="color:#3a342c;"> &nbsp;·&nbsp; </span>
                <a href="https://x.com/gethastur" style="color:#c9c2b0;text-decoration:none;">X</a>
              </p>
              <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#9e8e7c;">
                Powered by <a href="https://frontiertechhub.com" style="color:#fbca37;text-decoration:none;">Frontier Tech Hub</a>
              </p>
              <p style="margin:14px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6f675c;">
                Sent to ${esc(input.recipient)}. ${esc(input.footnote)}
                <br />© ${year} hastur
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
