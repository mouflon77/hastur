import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import type { AdminSession } from '#/data/adminTypes'
import { needsProfileHandle, parseProfileName } from '#/lib/profileName'
import {
  requestLoginCodeFn,
  setProfileNameFn,
  verifyLoginCodeFn,
} from '#/server/auth'

/** Survives a strict-mode remount so the emailed link is used once. */
const magicLinksStarted = new Set<string>()

export function ProfileAuth({
  session,
  onDone,
  linkEmail,
  linkCode,
  linkInvite,
}: {
  session: AdminSession | null
  onDone: (session: AdminSession) => void
  linkEmail?: string
  linkCode?: string
  linkInvite?: string
}) {
  const requestCode = useServerFn(requestLoginCodeFn)
  const verifyCode = useServerFn(verifyLoginCodeFn)
  const saveName = useServerFn(setProfileNameFn)
  const needsName = needsProfileHandle(session)
  const [email, setEmail] = useState(session?.email ?? linkEmail ?? '')
  const [inviteCode, setInviteCode] = useState(linkInvite ?? '')
  const [code, setCode] = useState(linkCode ?? '')
  const [sent, setSent] = useState(Boolean(linkCode))
  const [naming, setNaming] = useState(needsName)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (!linkEmail || !linkCode || needsName) return
    const key = `${linkEmail}:${linkCode}`
    if (magicLinksStarted.has(key)) return
    magicLinksStarted.add(key)
    start(async () => {
      try {
        const next = await verifyCode({
          data: {
            email: linkEmail,
            code: linkCode,
            inviteCode: linkInvite || undefined,
          },
        })
        if (next.role === 'member' && !next.name) {
          setNaming(true)
          return
        }
        onDone(next)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Sign-in failed')
      }
    })
  }, [linkCode, linkEmail, linkInvite, needsName, onDone, start, verifyCode])

  return (
    <div className="panel mx-auto mt-10 max-w-md space-y-5 p-6 md:p-8">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">
          {naming ? 'Choose a name' : 'Sign up / Log in'}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {naming
            ? session?.handleRevoked
              ? 'Your handle was revoked for not being acceptable. Choose a new one. It is public, has no spaces, is not an email address, stays under 20 characters, and has to be unique.'
              : 'Choose a handle. It is public, has no spaces, is not an email address, stays under 20 characters, and has to be unique. You can only save it once.'
            : 'Enter your email and we will send a one-time code. New accounts need an invite code, then a handle and a few questions.'}
        </p>
      </div>

      {naming ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            start(async () => {
              try {
                parseProfileName(name)
                const next = await saveName({ data: { name } })
                onDone(next)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not save that name')
              }
            })
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
              Handle
            </span>
            <input
              required
              autoComplete="username"
              maxLength={19}
              value={name}
              onChange={(e) => setName(e.target.value.replace(/\s/g, ''))}
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand/50"
            />
          </label>
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
          <button type="submit" disabled={pending} className="btn-amber w-full">
            {pending ? 'Saving…' : 'Save handle'}
          </button>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            start(async () => {
              try {
                if (!sent) {
                  await requestCode({ data: { email, inviteCode } })
                  setSent(true)
                  return
                }
                const next = await verifyCode({ data: { email, code, inviteCode } })
                if (needsProfileHandle(next)) {
                  setNaming(true)
                  return
                }
                onDone(next)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Sign-in failed')
              }
            })
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
              Invite code
            </span>
            <input
              autoComplete="off"
              value={inviteCode}
              disabled={sent}
              placeholder="Required for new accounts"
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 font-mono text-sm tracking-wide text-foreground outline-none focus:border-brand/50 disabled:opacity-60"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
              Email
            </span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              disabled={sent}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand/50 disabled:opacity-60"
            />
          </label>
          {sent ? (
            <label className="block space-y-1.5">
              <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                Code
              </span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                minLength={6}
                maxLength={12}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 font-mono text-sm tracking-[0.3em] text-foreground outline-none focus:border-brand/50"
              />
            </label>
          ) : null}
          {sent ? (
            <p className="text-xs text-muted-foreground">
              The code expires in 10 minutes and works once.
            </p>
          ) : null}
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
          <button type="submit" disabled={pending} className="btn-amber w-full">
            {pending ? 'Working…' : sent ? 'Continue' : 'Email me a code'}
          </button>
          {sent ? (
            <button
              type="button"
              className="w-full text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                setSent(false)
                setCode('')
                setError(null)
              }}
            >
              Change email or invite code
            </button>
          ) : null}
        </form>
      )}
    </div>
  )
}
