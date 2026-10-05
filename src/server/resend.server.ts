import { getServerEnv } from '#/server/env.server'

/** Send one sign-in code. The code is not logged. */
export async function sendLoginCodeEmail(
  email: string,
  code: string,
): Promise<void> {
  const key = await getServerEnv('RESEND_API_KEY')
  const from = await getServerEnv('RESEND_FROM')
  if (!key || !from) {
    throw new Error('Sign-in email is not set up yet')
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Your Hastur sign-in code',
      text: [
        `Your Hastur sign-in code is ${code}.`,
        '',
        'It expires in 10 minutes and works once.',
        'If you did not ask for this, you can ignore the email.',
      ].join('\n'),
    }),
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) {
    let detail = ''
    try {
      const body = (await res.json()) as { message?: string }
      if (typeof body.message === 'string') detail = body.message
    } catch {
      /* Resend sometimes returns an empty body */
    }
    console.error('[resend] send failed', res.status, detail)
    throw new Error('Could not send the sign-in code')
  }
}
