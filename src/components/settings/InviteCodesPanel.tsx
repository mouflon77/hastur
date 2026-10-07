import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import type { InviteCode } from '#/data/queries/invites'
import { formatInviteCode } from '#/lib/inviteCode'
import { generateInvitesFn, listInvitesFn } from '#/server/auth'

function when(value: string | null): string {
  if (!value) return 'Not used'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

export function InviteCodesPanel() {
  const list = useServerFn(listInvitesFn)
  const generate = useServerFn(generateInvitesFn)
  const [codes, setCodes] = useState<InviteCode[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    let cancelled = false
    list()
      .then((rows) => {
        if (!cancelled) setCodes(rows)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load invite codes')
        }
      })
    return () => {
      cancelled = true
    }
  }, [list])

  return (
    <section className="panel space-y-4 p-5 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Invite codes</h2>
          <p className="mt-1 max-w-xl text-xs text-muted-foreground">
            New accounts need one of these to sign up. Each code works once.
            Generating adds 10 more and keeps the ones already issued.
          </p>
        </div>
        <button
          type="button"
          className="btn-amber text-xs"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null)
              try {
                setCodes(await generate())
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Could not generate codes')
              }
            })
          }
        >
          {pending ? 'Generating…' : 'Generate 10'}
        </button>
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <ul className="space-y-2">
        {(codes ?? []).map((invite) => {
          const label = formatInviteCode(invite.code)
          const used = Boolean(invite.activated_at)
          return (
            <li
              key={invite.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-black/25 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="font-mono text-sm tracking-wide text-foreground">{label}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {used
                    ? `Used ${when(invite.activated_at)} by ${invite.activated_by}`
                    : `Ready · issued ${when(invite.created_at)}`}
                </p>
              </div>
              <button
                type="button"
                className="btn-glass text-xs"
                onClick={() => {
                  void navigator.clipboard.writeText(label).then(() => {
                    setCopied(invite.id)
                  })
                }}
              >
                {copied === invite.id ? 'Copied' : 'Copy'}
              </button>
            </li>
          )
        })}
        {codes && codes.length === 0 ? (
          <li className="text-xs text-muted-foreground">No invite codes yet.</li>
        ) : null}
      </ul>
    </section>
  )
}
