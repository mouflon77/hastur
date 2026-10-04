import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { requestLoginCodeFn, verifyLoginCodeFn } from '#/server/auth'
import type { AdminSession } from '#/data/adminTypes'

export function AdminLoginPanel({
  onLoggedIn,
}: {
  onLoggedIn: (session: AdminSession) => void
  resetToken?: string
}) {
  const requestCode = useServerFn(requestLoginCodeFn)
  const verifyCode = useServerFn(verifyLoginCodeFn)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <div className="panel mx-auto mt-10 max-w-md space-y-5 p-6 md:p-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Sign in</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Allowlisted emails only. We email a one-time code. It expires in 10
          minutes and works once.
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          start(async () => {
            try {
              if (!sent) {
                await requestCode({ data: { email } })
                setSent(true)
                return
              }
              const session = await verifyCode({ data: { email, code } })
              onLoggedIn(session)
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Sign-in failed')
            }
          })
        }}
      >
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
            If that email is on the list, the code is on its way.
          </p>
        ) : null}
        {error ? <p className="text-xs text-red-400">{error}</p> : null}
        <button type="submit" disabled={pending} className="btn-amber w-full">
          {pending ? 'Working…' : sent ? 'Sign in' : 'Email me a code'}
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
            Use a different email
          </button>
        ) : null}
      </form>
    </div>
  )
}
