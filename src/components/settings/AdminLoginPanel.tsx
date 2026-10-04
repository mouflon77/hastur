import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { loginAdminFn, setPasswordFromResetFn } from '#/server/auth'
import type { AdminSession } from '#/data/adminTypes'

export function AdminLoginPanel({
  onLoggedIn,
  resetToken,
}: {
  onLoggedIn: (session: AdminSession) => void
  resetToken?: string
}) {
  const login = useServerFn(loginAdminFn)
  const setFromReset = useServerFn(setPasswordFromResetFn)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (resetToken) {
    return (
      <div className="panel mx-auto mt-10 max-w-md space-y-5 p-6 md:p-8">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Choose a password</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            This link is for one allowlisted email. It works once, for 24 hours.
          </p>
        </div>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            start(async () => {
              try {
                const session = await setFromReset({
                  data: { token: resetToken, password },
                })
                onLoggedIn(session)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not set password')
              }
            })
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
              New password
            </span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand/50"
            />
          </label>
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
          <button type="submit" disabled={pending} className="btn-amber w-full">
            {pending ? 'Saving…' : 'Save password and sign in'}
          </button>
        </form>
      </div>
    )
  }

  return (
    <div className="panel mx-auto mt-10 max-w-md space-y-5 p-6 md:p-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Sign in</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Allowlisted emails only. If you already chose a password, use that.
          Until then, the shared admin password still works. After you save
          your own, the shared one stops working for your email.
        </p>
      </div>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          start(async () => {
            try {
              const session = await login({ data: { email, password } })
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
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand/50"
            placeholder="you@example.com"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            Password
          </span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-foreground outline-none focus:border-brand/50"
          />
        </label>
        {error ? <p className="text-xs text-red-400">{error}</p> : null}
        <button type="submit" disabled={pending} className="btn-amber w-full">
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
        <p className="text-xs text-muted-foreground">
          Forgot it? An admin can create a one-time set-password link from the
          Admins tab.
        </p>
      </form>
    </div>
  )
}
