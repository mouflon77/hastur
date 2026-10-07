import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import { BetaTesterBadge } from '#/components/brand/Hastur'
import type { MemberUser } from '#/data/queries/members'
import { addMemberFn, deleteMemberFn, listMembersFn } from '#/server/auth'

export function MembersPanel() {
  const list = useServerFn(listMembersFn)
  const add = useServerFn(addMemberFn)
  const remove = useServerFn(deleteMemberFn)
  const [members, setMembers] = useState<MemberUser[] | null>(null)
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    let cancelled = false
    list()
      .then((rows) => {
        if (!cancelled) setMembers(rows)
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load members')
        }
      })
    return () => {
      cancelled = true
    }
  }, [list])

  return (
    <section className="panel space-y-4 p-5 md:p-6">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Members</h2>
        <p className="mt-1 max-w-xl text-xs text-muted-foreground">
          People who signed up, plus anyone you add here. Adding someone emails
          them that they have early access. They can see tokens, coins, and the
          multi-column board. They cannot match a coin to a story or open these
          settings.
        </p>
      </div>
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
      <ul className="space-y-2">
        {(members ?? []).map((member) => (
          <li
            key={member.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3 py-2.5"
          >
            <p className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-foreground">
              {member.name ? (
                <span className="font-semibold">{member.name}</span>
              ) : (
                <span className="text-muted-foreground">no name</span>
              )}
              <span className="truncate text-muted-foreground">{member.email}</span>
              <BetaTesterBadge />
            </p>
            <button
              type="button"
              className="btn-glass text-xs"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null)
                  try {
                    await remove({ data: { email: member.email } })
                    setMembers(await list())
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Remove failed')
                  }
                })
              }
            >
              Remove
            </button>
          </li>
        ))}
        {members && members.length === 0 ? (
          <li className="text-xs text-muted-foreground">No members yet.</li>
        ) : null}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setError(null)
          start(async () => {
            try {
              await add({ data: { email } })
              setEmail('')
              setMembers(await list())
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not add member')
            }
          })
        }}
      >
        <label className="min-w-[16rem] flex-1 text-xs">
          <span className="mb-1 block font-semibold text-muted-foreground">
            Member email
          </span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>
        <button type="submit" className="btn-amber" disabled={pending}>
          {pending ? 'Saving…' : 'Add member'}
        </button>
      </form>
    </section>
  )
}
