import { Link, useRouterState } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Menu, RefreshCw, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BetaTesterBadge, HasturLogo } from '#/components/brand/Hastur'
import { ProfileMenu } from '#/components/shell/ProfileMenu'
import type { AdminSession } from '#/data/adminTypes'
import { cn } from '#/lib/cn'
import { getAdminSessionFn } from '#/server/auth'

function SignupHint() {
  return (
    <Link
      to="/login"
      className="absolute top-[calc(100%+2px)] right-full z-40 flex items-start sm:top-1/2 sm:right-[calc(100%+6px)] sm:-translate-y-1/2 sm:items-center"
    >
      <span className="text-right text-sm leading-tight font-extrabold whitespace-nowrap text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]">
        Received a code?
        <span className="block">Sign up here</span>
      </span>
      <svg
        viewBox="0 0 64 44"
        className="mt-0.5 ml-1 h-9 w-14 shrink-0 overflow-visible sm:hidden"
        aria-hidden
      >
        <path
          d="M2 30 C 16 28, 36 14, 54 6"
          fill="none"
          stroke="#fff"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M54 6 L40 2"
          fill="none"
          stroke="#fff"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d="M54 6 L44 18"
          fill="none"
          stroke="#fff"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
      <svg
        viewBox="0 0 92 48"
        className="ml-1 hidden h-10 w-[4.75rem] shrink-0 overflow-visible sm:block"
        aria-hidden
      >
        <path
          d="M2 10 C 30 2, 58 16, 90 24"
          fill="none"
          stroke="#fff"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M90 24 L72 12"
          fill="none"
          stroke="#fff"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <path
          d="M90 24 L74 38"
          fill="none"
          stroke="#fff"
          strokeWidth="7"
          strokeLinecap="round"
        />
      </svg>
    </Link>
  )
}

function canOpenSettings(session: AdminSession | null | undefined) {
  return (
    session?.role === 'super' ||
    session?.role === 'admin' ||
    session?.role === 'advisor'
  )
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

  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const signedIn = Boolean(session)
  const homeTo = signedIn ? '/pulse' : '/'
  const navLinks = [
    ...(signedIn ? [{ to: '/pulse' as const, label: 'Pulse' }] : []),
    { to: '/faq' as const, label: 'FAQ' },
    ...(canOpenSettings(session)
      ? [{ to: '/settings' as const, label: 'Admin' }]
      : []),
  ]

  return (
    <header className="sticky top-0 z-50 min-h-16 border-b border-white/10 bg-[#0d0e13]/80 shadow-[0_4px_30px_rgba(0,0,0,0.5)] backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 md:px-6">
        <div className="flex items-center gap-8">
          <Link
            to={homeTo}
            className="group transition-opacity hover:opacity-90"
            aria-label="hastur home"
          >
            <HasturLogo className="drop-shadow-[0_0_14px_rgba(251,202,55,0.35)]" />
          </Link>

          {navLinks.length ? (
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
          ) : null}
        </div>

        <div className="flex flex-1 items-center justify-end gap-2 sm:gap-3">
          {signedIn ? (
            <label className="relative hidden w-full max-w-xs md:block">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
              <input
                type="search"
                placeholder="Search coins, tickers, stories..."
                className="w-full rounded-full border border-white/10 bg-surface py-1.5 pr-3 pl-9 text-xs text-foreground outline-none placeholder:text-muted-foreground/50 focus:border-brand focus:ring-1 focus:ring-brand/40"
              />
            </label>
          ) : null}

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
            <span className="inline-block h-9 w-9" aria-hidden />
          ) : session ? (
            <span className="inline-flex items-center gap-2">
              {session.role === 'member' ? <BetaTesterBadge /> : null}
              <ProfileMenu session={session} onSession={setSession} />
            </span>
          ) : (
            <span className="relative">
              <Link
                to="/login"
                className="btn-amber text-xs tracking-wide whitespace-nowrap uppercase"
              >
                Sign up / Log in
              </Link>
              {pathname === '/' ? <SignupHint /> : null}
            </span>
          )}

          {navLinks.length ? (
            <button
              type="button"
              className="btn-glass p-2 md:hidden"
              aria-label="Menu"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          ) : null}
        </div>
      </div>

      {open && navLinks.length ? (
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
