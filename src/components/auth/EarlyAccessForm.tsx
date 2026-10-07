import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { requestEarlyAccessFn } from '#/server/auth'

export function EarlyAccessForm() {
  const requestAccess = useServerFn(requestEarlyAccessFn)
  const [email, setEmail] = useState('')
  const [pumpfun, setPumpfun] = useState('')
  const [fomo, setFomo] = useState('')
  const [pons, setPons] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (sent) {
    return (
      <div className="panel mx-auto mt-6 max-w-md space-y-2 p-6">
        <h2 className="text-sm font-semibold">Request sent</h2>
        <p className="text-sm text-muted-foreground">
          We&apos;ll review {email} and your trading profiles. If you&apos;re
          approved, we&apos;ll email you a way in.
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
            await requestAccess({
              data: {
                email,
                pumpfun_url: pumpfun || null,
                fomo_url: fomo || null,
                pons_url: pons || null,
              },
            })
            setSent(true)
          } catch (err) {
            setError(
              err instanceof Error ? err.message : 'Could not send that request',
            )
          }
        })
      }}
    >
      <div>
        <h2 className="text-sm font-semibold">Request early access</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Email plus at least one public trading profile so we can review you
          before approval.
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
      <label className="block space-y-1.5">
        <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
          Pump.fun profile
        </span>
        <input
          type="url"
          value={pumpfun}
          onChange={(event) => setPumpfun(event.target.value)}
          placeholder="https://pump.fun/profile/…"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
          FOMO profile
        </span>
        <input
          type="url"
          value={fomo}
          onChange={(event) => setFomo(event.target.value)}
          placeholder="https://fomo.family/profile/…"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
        />
      </label>
      <label className="block space-y-1.5">
        <span className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
          Pons profile
        </span>
        <input
          type="url"
          value={pons}
          onChange={(event) => setPons(event.target.value)}
          placeholder="https://…/traders/… or /profile/…"
          className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
        />
      </label>
      <p className="text-[11px] text-muted-foreground">
        At least one profile link is required.
      </p>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <button type="submit" className="btn-amber w-full text-xs" disabled={pending}>
        {pending ? 'Sending…' : 'Request access'}
      </button>
    </form>
  )
}
