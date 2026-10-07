import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import { BetaTesterBadge } from '#/components/brand/Hastur'
import type { AccessRequest } from '#/data/queries/accessRequests'
import { decideEarlyAccessFn, listAccessRequestsFn } from '#/server/auth'

function when(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

function ProfileLinks({ row }: { row: AccessRequest }) {
  const links = [
    row.pumpfun_url ? { label: 'Pump.fun', href: row.pumpfun_url } : null,
    row.fomo_url ? { label: 'FOMO', href: row.fomo_url } : null,
    row.pons_url ? { label: 'Pons', href: row.pons_url } : null,
  ].filter(Boolean) as Array<{ label: string; href: string }>

  if (!links.length) {
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">No profiles linked</p>
    )
  }

  return (
    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
      {links.map((link) => (
        <a
          key={link.href}
          href={link.href}
          target="_blank"
          rel="noreferrer"
          className="text-brand underline-offset-2 hover:underline"
        >
          {link.label}
        </a>
      ))}
    </p>
  )
}

export function AccessRequestsPanel() {
  const list = useServerFn(listAccessRequestsFn)
  const decide = useServerFn(decideEarlyAccessFn)
  const [rows, setRows] = useState<AccessRequest[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    let cancelled = false
    list()
      .then((next) => {
        if (!cancelled) setRows(next)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load requests')
        }
      })
    return () => {
      cancelled = true
    }
  }, [list])

  function choose(email: string, decision: 'approved' | 'declined') {
    setError(null)
    start(async () => {
      try {
        setRows(await decide({ data: { email, decision } }))
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not update that request')
      }
    })
  }

  return (
    <section className="panel space-y-4 p-5 md:p-6">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Early access requests</h2>
        <p className="mt-1 max-w-xl text-xs text-muted-foreground">
          People who submitted an email and trading profiles. Approve adds them
          as a member and emails them that they have early access. Decline keeps
          them out.
        </p>
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <ul className="space-y-2">
        {(rows ?? []).map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-black/25 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 truncate text-sm text-foreground">
                <span className="truncate">{row.email}</span>
                {row.status === 'approved' ? <BetaTesterBadge /> : null}
              </p>
              <ProfileLinks row={row} />
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {row.status === 'pending'
                  ? `Waiting · ${when(row.created_at)}`
                  : row.status === 'approved'
                    ? `Approved ${when(row.decided_at)}`
                    : `Declined ${when(row.decided_at)}`}
              </p>
            </div>
            {row.status === 'approved' ? null : (
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-amber text-xs"
                  disabled={pending}
                  onClick={() => choose(row.email, 'approved')}
                >
                  Approve
                </button>
                {row.status === 'pending' ? (
                  <button
                    type="button"
                    className="btn-glass text-xs"
                    disabled={pending}
                    onClick={() => choose(row.email, 'declined')}
                  >
                    Decline
                  </button>
                ) : null}
              </div>
            )}
          </li>
        ))}
        {rows && rows.length === 0 ? (
          <li className="text-xs text-muted-foreground">No requests yet.</li>
        ) : null}
      </ul>
    </section>
  )
}
