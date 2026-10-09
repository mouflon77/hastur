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

type InviteBucket = 'new' | 'copied' | 'used'

const BUCKETS: Array<{ id: InviteBucket; label: string }> = [
  { id: 'new', label: 'New' },
  { id: 'copied', label: 'Copied' },
  { id: 'used', label: 'Used' },
]

function bucketOf(invite: InviteCode): InviteBucket {
  if (invite.activated_at) return 'used'
  if (invite.copied_at) return 'copied'
  return 'new'
}

export function InviteCodesPanel() {
  const list = useServerFn(listInvitesFn)
  const generate = useServerFn(generateInvitesFn)
  const markCopied = useServerFn(markInviteCopiedFn)
  const [codes, setCodes] = useState<InviteCode[] | null>(null)
  const [bucket, setBucket] = useState<InviteBucket>('new')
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

  const visible = (codes ?? []).filter((invite) => bucketOf(invite) === bucket)
  const counts = {
    new: (codes ?? []).filter((invite) => bucketOf(invite) === 'new').length,
    copied: (codes ?? []).filter((invite) => bucketOf(invite) === 'copied').length,
    used: (codes ?? []).filter((invite) => bucketOf(invite) === 'used').length,
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {BUCKETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setBucket(item.id)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-bold tracking-wide',
                bucket === item.id
                  ? 'border-brand/40 bg-brand/15 text-brand'
                  : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
              )}
            >
              {item.label}
              {codes ? ` ${counts[item.id]}` : ''}
            </button>
          ))}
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
                setBucket('new')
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
        {visible.map((invite) => {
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
        {codes && visible.length === 0 ? (
          <li className="text-xs text-muted-foreground">
            {bucket === 'new'
              ? 'No new codes.'
              : bucket === 'copied'
                ? 'No copied codes waiting for signup.'
                : 'No used codes yet.'}
          </li>
        ) : null}
      </ul>
    </section>
  )
}
