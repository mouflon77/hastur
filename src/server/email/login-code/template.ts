/** Hastur sign-in code email. Inline styles only — mail clients drop stylesheets. */

export type LoginCodeEmail = {
  email: string
  code: string
  /** Absolute /login URL that already carries the email and code. */
  signInUrl: string
  origin: string
  inviteCode?: string
}

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 12345678 → 1234 5678. The sign-in form ignores the space. */
export function displayLoginCode(code: string): string {
  const digits = code.replace(/\s/g, '')
  if (digits.length !== 8) return digits
  return `${digits.slice(0, 4)} ${digits.slice(4)}`
}

export function loginCodeLink(
  origin: string,
  email: string,
  code: string,
  inviteCode?: string,
): string {
  const url = new URL('/login', origin)
  url.searchParams.set('email', email)
  url.searchParams.set('code', code.replace(/\s/g, ''))
  const invite = inviteCode?.trim()
  if (invite) url.searchParams.set('invite', invite)
  return url.href
}

export function renderLoginCodeEmail(input: LoginCodeEmail): {
  html: string
  text: string
} {
  const code = displayLoginCode(input.code)
  const origin = input.origin.replace(/\/$/, '')
  const logo = `${origin}/brand/hastur-mark.png`
  const year = new Date().getUTCFullYear()
  const links = [
    ['FAQ', `${origin}/faq`],
    ['Privacy', `${origin}/privacy`],
    ['Terms', `${origin}/terms`],
    ['Cookies', `${origin}/cookies`],
  ] as const

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Your hastur sign-in code</title>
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
              <p style="margin:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:#fbca37;">Sign-in code</p>
              <h1 style="margin:0 0 12px;font-family:Arial,Helvetica,sans-serif;font-size:28px;line-height:1.2;font-weight:700;color:#e3e1e9;">Your code is ready</h1>
              <p style="margin:0 0 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#c9c2b0;">Select the numbers below to copy them. The space in the middle does not matter. This code expires in 10 minutes and works once.</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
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
              <p style="margin:18px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#c9c2b0;text-align:center;">The button uses this code and opens hastur already signed in.</p>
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
                Sent to ${esc(input.email)}. If you did not ask for this code, you can ignore this email.
                <br />© ${year} hastur
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  const text = [
    `Your hastur sign-in code is ${code}.`,
    '',
    'Select the code to copy it. The space does not matter.',
    'It expires in 10 minutes and works once.',
    '',
    'Or open this link. It uses the code and signs you in:',
    input.signInUrl,
    '',
    `FAQ ${origin}/faq`,
    `Privacy ${origin}/privacy`,
    `Terms ${origin}/terms`,
    `Cookies ${origin}/cookies`,
    'X https://x.com/gethastur',
    'Powered by Frontier Tech Hub https://frontiertechhub.com',
    '',
    `Sent to ${input.email}. If you did not ask for this, you can ignore the email.`,
  ].join('\n')

  return { html, text }
}
