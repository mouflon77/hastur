import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { loginAdminFn } from '#/server/auth'
import type { AdminSession } from '#/data/adminTypes'

export function AdminLoginPanel({
  onLoggedIn,
}: {
  onLoggedIn: (session: AdminSession) => void
}) {
  const login = useServerFn(loginAdminFn)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  return (
    <div className="panel mx-auto mt-10 max-w-md space-y-5 p-6 md:p-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Admin sign-in</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Settings is locked. Sign in with an allowlisted email and the shared
          admin password.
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
        {error ? <p className="text-xs text-risk">{error}</p> : null}
        <button type="submit" disabled={pending} className="btn-amber w-full">
          {pending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}
