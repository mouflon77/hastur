import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import type { AdminSession } from '#/data/adminTypes'
import { setOwnPasswordFn } from '#/server/auth'

/** Signed-in person replaces the shared password, or changes their own. */
export function AccountPasswordCard({
  session,
  onUpdated,
}: {
  session: AdminSession
  onUpdated: (session: AdminSession) => void
}) {
  const save = useServerFn(setOwnPasswordFn)
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()

  return (
    <form
      className="panel space-y-4 p-5 md:p-6"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        setDone(false)
        start(async () => {
          try {
            const next = await save({
              data: { currentPassword, nextPassword },
            })
            setCurrentPassword('')
            setNextPassword('')
            setDone(true)
            onUpdated(next)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save password')
          }
        })
      }}
    >
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Your password</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {session.has_password
            ? 'This account uses your own password. The shared admin password no longer signs you in.'
            : 'You are still on the shared admin password. Choose your own so only you can sign in as this email.'}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            Current password
          </span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
            New password
          </span>
          <input
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={nextPassword}
            onChange={(e) => setNextPassword(e.target.value)}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      {done ? (
        <p className="text-xs text-signal">Password saved.</p>
      ) : null}
      <button type="submit" disabled={pending} className="btn-amber">
        {pending ? 'Saving…' : 'Save password'}
      </button>
    </form>
  )
}
