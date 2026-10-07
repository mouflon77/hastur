import { Link, useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Menu, RefreshCw, Search, X } from 'lucide-react'
import { useEffect, useState, useTransition } from 'react'
import { HasturLogo } from '#/components/brand/Hastur'
import type { AdminSession } from '#/data/adminTypes'
import { cn } from '#/lib/cn'
import { getAdminSessionFn, logoutAdminFn } from '#/server/auth'

const links = [
  { to: '/pulse', label: 'Pulse' },
  { to: '/settings', label: 'Settings' },
] as const

function isAdmin(session: AdminSession | null | undefined) {
  return session?.role === 'super' || session?.role === 'admin'
}

export function TopNav({
  onRefresh,
  refreshing,
}: {
  onRefresh?: () => void
  refreshing?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState<AdminSession | null>(null)
  const [ready, setReady] = useState(false)
  const loadSession = useServerFn(getAdminSessionFn)
  const logout = useServerFn(logoutAdminFn)
  const navigate = useNavigate()
  const [pending, start] = useTransition()

  useEffect(() => {
    let cancelled = false
    loadSession()
      .then((next) => {
        if (!cancelled) setSession(next)
      })
      .catch(() => {
        if (!cancelled) setSession(null)
      })
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [loadSession])

  const navLinks = links.filter((l) => l.to !== '/settings' || isAdmin(session))
  const label = session?.name || (isAdmin(session) ? session?.email : null)

  return (
    <header className="sticky top-0 z-50 h-16 border-b border-white/10 bg-[#0d0e13]/80 shadow-[0_4px_30px_rgba(0,0,0,0.5)] backdrop-blur-xl">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-4 px-4 md:px-6">
        <div className="flex items-center gap-8">
          <Link
            to="/pulse"
            className="group transition-opacity hover:opacity-90"
            aria-label="hastur home"
          >
            <HasturLogo className="drop-shadow-[0_0_14px_rgba(251,202,55,0.35)]" />
          </Link>

          <nav className="hidden items-center gap-6 md:flex">
            {navLinks.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                className="text-[13px] font-semibold tracking-wide text-muted-foreground transition-colors hover:text-foreground"
                activeProps={{
                  className: 'text-[13px] font-bold tracking-wide text-brand',
                }}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:gap-3">
          <label className="relative hidden w-full max-w-xs md:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
            <input
              type="search"
              placeholder="Search coins, tickers, stories..."
              className="w-full rounded-full border border-white/10 bg-surface py-1.5 pr-3 pl-9 text-xs text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-brand focus:ring-1 focus:ring-brand/40"
            />
          </label>

          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="btn-glass"
              aria-label="Refresh"
            >
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          ) : null}

          {!ready ? (
            <span className="inline-block h-9 w-28" aria-hidden />
          ) : label ? (
            <div className="flex items-center gap-2">
              <span className="max-w-[9rem] truncate text-xs font-semibold text-foreground">
                {label}
              </span>
              <button
                type="button"
                className="btn-glass text-xs"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    await logout()
                    setSession(null)
                    setOpen(false)
                    void navigate({ to: '/pulse' })
                  })
                }
              >
                Sign out
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="btn-amber text-xs tracking-wide whitespace-nowrap uppercase"
            >
              Sign up / Log in
            </Link>
          )}

          <button
            type="button"
            className="btn-glass p-2 md:hidden"
            aria-label="Menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-white/10 bg-[#0d0e13]/95 px-4 py-3 backdrop-blur-xl md:hidden">
          <div className="flex flex-col gap-3">
            {navLinks.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className="text-sm text-muted-foreground"
                activeProps={{ className: 'text-sm font-bold text-brand' }}
              >
                {l.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  )
}
