import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import type { AdminSession } from '#/data/adminTypes'
import { parseProfileName } from '#/lib/profileName'
import {
  requestLoginCodeFn,
  setProfileNameFn,
  verifyLoginCodeFn,
} from '#/server/auth'

export function ProfileAuth({
  session,
  onDone,
}: {
  session: AdminSession | null
  onDone: (session: AdminSession) => void
}) {
  const requestCode = useServerFn(requestLoginCodeFn)
  const verifyCode = useServerFn(verifyLoginCodeFn)
  const saveName = useServerFn(setProfileNameFn)
  const needsName = session?.role === 'member' && !session.name
  const [email, setEmail] = useState(session?.email ?? '')
  const [inviteCode, setInviteCode] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [naming, setNaming] = useState(needsName)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <div className="panel mx-auto mt-10 max-w-md space-y-5 p-6 md:p-8">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">
          {naming ? 'Choose a name' : 'Sign up / Log in'}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {naming
            ? 'This name is public on your profile. No spaces, under 20 characters, and it has to be unique. A few questions come next.'
            : 'Enter your email and we will send a one-time code. New accounts need an invite code, then a name and a few questions.'}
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
              Name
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
            {pending ? 'Saving…' : 'Save name'}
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
                if (next.role === 'member' && !next.name) {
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
