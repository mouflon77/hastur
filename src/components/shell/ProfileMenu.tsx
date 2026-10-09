import { useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { User } from 'lucide-react'
import { useEffect, useRef, useState, useTransition } from 'react'
import { BetaTesterBadge } from '#/components/brand/Hastur'
import type { AdminSession } from '#/data/adminTypes'
import { isAcceptableHandle, parseProfileName } from '#/lib/profileName'
import { logoutAdminFn, setProfileNameFn } from '#/server/auth'

export function ProfileMenu({
  session,
  onSession,
}: {
  session: AdminSession
  onSession: (next: AdminSession | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(session.name ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const root = useRef<HTMLDivElement>(null)
  const saveName = useServerFn(setProfileNameFn)
  const logout = useServerFn(logoutAdminFn)
  const navigate = useNavigate()

  useEffect(() => {
    setName(session.name ?? '')
  }, [session.name])

  useEffect(() => {
    if (!open) return
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={root}>
      <button
        type="button"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-brand/40 bg-brand/20 text-sm font-bold text-brand"
        aria-label="Profile"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <User className="h-4 w-4" />
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-white/10 bg-[#12131a] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.45)]">
          <p className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold">
              {isAcceptableHandle(session.name, session.email)
                ? session.name
                : 'Choose a handle'}
            </span>
            {session.role === 'member' ? <BetaTesterBadge /> : null}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{session.email}</p>
          {session.role === 'member' ? (
            <p className="mt-3 text-[11px] text-muted-foreground">
              {isAcceptableHandle(session.name, session.email)
                ? 'Your handle is set. It can only be changed by an admin.'
                : 'Choose your handle on the sign-in screen. It can only be saved once.'}
            </p>
          ) : (
          <form
              className="mt-4 space-y-2"
              onSubmit={(event) => {
                event.preventDefault()
                setError(null)
                start(async () => {
                  try {
                    parseProfileName(name)
                    const next = await saveName({ data: { name } })
                    onSession(next)
                    setOpen(false)
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not save that name')
                  }
                })
              }}
            >
              <label className="block space-y-1.5">
                <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
                  Handle
                </span>
                <input
                  required
                  maxLength={19}
                  value={name}
                  onChange={(event) => setName(event.target.value.replace(/\s/g, ''))}
                  className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-brand/50"
                />
              </label>
              <p className="text-[11px] text-muted-foreground">
                No spaces, not an email address, under 20 characters, and it has to stay unique.
              </p>
              {error ? <p className="text-xs text-red-400">{error}</p> : null}
              <button type="submit" className="btn-amber w-full text-xs" disabled={pending}>
                {pending ? 'Saving…' : 'Save handle'}
              </button>
            </form>
          )}
          <button
            type="button"
            className="btn-glass mt-3 w-full text-xs"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await logout()
                onSession(null)
                setOpen(false)
                void navigate({ to: '/pulse' })
              })
            }
          >
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  )
}
