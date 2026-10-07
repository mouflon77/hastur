import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { requestEarlyAccessFn } from '#/server/auth'

export function EarlyAccessForm() {
  const requestAccess = useServerFn(requestEarlyAccessFn)
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (sent) {
    return (
      <div className="panel mx-auto mt-6 max-w-md space-y-2 p-6">
        <h2 className="text-sm font-semibold">Request sent</h2>
        <p className="text-sm text-muted-foreground">
          We'll review {email}. If you're approved, we'll email you a link to
          sign in.
        </p>
      </div>
    )
  }

  return (
    <form
      className="panel mx-auto mt-6 max-w-md space-y-4 p-6"
      onSubmit={(event) => {
        event.preventDefault()
        setError(null)
        start(async () => {
          try {
            await requestAccess({ data: { email } })
            setSent(true)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not send that request')
          }
        })
      }}
    >
      <div>
        <h2 className="text-sm font-semibold">Request early access</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Leave your email. An admin will approve or decline it. Approval
          emails you a way in.
        </p>
      </div>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
          Email
        </span>
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
        />
      </label>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <button type="submit" className="btn-amber w-full text-xs" disabled={pending}>
        {pending ? 'Sending…' : 'Submit email'}
      </button>
    </form>
  )
}
