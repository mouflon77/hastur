import { getRequest } from '@tanstack/react-start/server'
import {
  loginCodeLink,
  renderLoginCodeEmail,
} from '#/server/email/login-code/template'
import { getServerEnv } from '#/server/env.server'

function appOrigin(): string {
  try {
    return new URL(getRequest().url).origin
  } catch {
    return 'https://hastur.io'
  }
}

function signInUrl(): string {
  return new URL('/login', appOrigin()).href
}

/** Send one sign-in code. The code is not logged. */
export async function sendLoginCodeEmail(
  email: string,
  code: string,
  inviteCode?: string,
): Promise<void> {
  const key = await getServerEnv('RESEND_API_KEY')
  const from = await getServerEnv('RESEND_FROM')
  if (!key || !from) {
    throw new Error('Sign-in email is not set up yet')
  }
  const origin = appOrigin()
  const message = renderLoginCodeEmail({
    email,
    code,
    inviteCode,
    origin,
    signInUrl: loginCodeLink(origin, email, code, inviteCode),
  })
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Your hastur sign-in code',
      text: message.text,
      html: message.html,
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

/** Tell a person an admin just gave them early access. */
export async function sendEarlyAccessEmail(email: string): Promise<void> {
  const key = await getServerEnv('RESEND_API_KEY')
  const from = await getServerEnv('RESEND_FROM')
  if (!key || !from) {
    throw new Error('Sign-in email is not set up yet')
  }
  const url = signInUrl()
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'You have early access to Hastur',
      text: [
        'You have early access to Hastur.',
        '',
        'Sign in with this email address:',
        url,
        '',
        "We'll email you a one-time code. Then you'll choose a name and answer a few short questions.",
        '',
        "If you weren't expecting this, you can ignore this email.",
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
    console.error('[resend] early access send failed', res.status, detail)
    throw new Error('Could not send the early access email')
  }
}
