import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import type { InviteCode } from '#/data/queries/invites'
import { formatInviteCode } from '#/lib/inviteCode'
import { cn } from '#/lib/cn'
import {
  generateInvitesFn,
  listInvitesFn,
  markInviteCopiedFn,
} from '#/server/auth'

function when(value: string | null): string {
  if (!value) return 'Not used'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

function memberLabel(invite: InviteCode): string {
  if (invite.activated_member_name) return invite.activated_member_name
  return invite.activated_by ?? 'member'
}

export function InviteCodesPanel() {
  const list = useServerFn(listInvitesFn)
  const generate = useServerFn(generateInvitesFn)
  const markCopied = useServerFn(markInviteCopiedFn)
  const [codes, setCodes] = useState<InviteCode[] | null>(null)
  const [error, setError] = useState<string | null>(null)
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
            Copied codes grey out until someone claims them — then the member
            shows here.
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
          const copied = Boolean(invite.copied_at)
          const dimmed = used || copied
          return (
            <li
              key={invite.id}
              className={cn(
                'flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5',
                dimmed
                  ? 'border-white/5 bg-black/10 opacity-55'
                  : 'border-white/8 bg-black/25',
              )}
            >
              <div className="min-w-0">
                <p
                  className={cn(
                    'font-mono text-sm tracking-wide',
                    dimmed ? 'text-muted-foreground' : 'text-foreground',
                  )}
                >
                  {label}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {used
                    ? `Used ${when(invite.activated_at)} · ${memberLabel(invite)}`
                    : copied
                      ? `Copied · waiting for signup · issued ${when(invite.created_at)}`
                      : `Ready · issued ${when(invite.created_at)}`}
                </p>
              </div>
              {used ? (
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {memberLabel(invite)}
                </span>
              ) : (
                <button
                  type="button"
                  className="btn-glass text-xs"
                  disabled={pending || copied}
                  onClick={() =>
                    start(async () => {
                      setError(null)
                      try {
                        setCodes(await markCopied({ data: { id: invite.id } }))
                        try {
                          await navigator.clipboard.writeText(label)
                        } catch {
                          /* still grey the code even if clipboard is blocked */
                        }
                      } catch (err) {
                        setError(
                          err instanceof Error
                            ? err.message
                            : 'Could not mark that code',
                        )
                      }
                    })
                  }
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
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
