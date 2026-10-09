import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import {
  declineCookies,
  readCookiePrefs,
  saveCookiePrefs,
  type CookiePrefs,
} from '#/lib/watchlist'

export const COOKIE_CHOICE_EVENT = 'hastur-cookies'
export const COOKIE_PREFS_EVENT = 'hastur-cookie-prefs'

/** Re-open the cookie banner so people can change what they store. */
export function openCookiePreferences() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(COOKIE_PREFS_EVENT))
}

const DEFAULT_PREFS: CookiePrefs = { watch: true, returns: true }

export function CookieNotice() {
  const [open, setOpen] = useState(false)
  const [prefs, setPrefs] = useState<CookiePrefs>(DEFAULT_PREFS)

  useEffect(() => {
    const current = readCookiePrefs()
    setOpen(current == null)
    if (current) setPrefs(current)
    const onPrefs = () => {
      const next = readCookiePrefs()
      setPrefs(next ?? DEFAULT_PREFS)
      setOpen(true)
    }
    window.addEventListener(COOKIE_PREFS_EVENT, onPrefs)
    return () => window.removeEventListener(COOKIE_PREFS_EVENT, onPrefs)
  }, [])

  if (!open) return null

  function finish(next: CookiePrefs) {
    if (!next.watch && !next.returns) declineCookies()
    else saveCookiePrefs(next)
    setPrefs(next)
    setOpen(false)
    window.dispatchEvent(new Event(COOKIE_CHOICE_EVENT))
  }

  return (
    <>
      <div className="h-44 shrink-0" aria-hidden="true" />
      <div
        role="dialog"
        aria-label="Cookie notice"
        className="fixed inset-x-0 bottom-0 z-[45] border-t border-white/10 bg-[#12141c]/95 px-4 py-4 shadow-[0_-12px_40px_rgba(0,0,0,0.45)] backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Choose what this browser remembers. Admin sign-in uses a separate
            session cookie. We don’t use cookies for ads.{' '}
            <Link
              to="/cookies"
              className="text-brand underline-offset-2 hover:underline"
            >
              Cookie policy
            </Link>
          </p>
          <div className="flex flex-col gap-2 text-sm sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-start gap-2 text-foreground">
                <input
                  id="cookie-watch"
                  type="checkbox"
                  className="mt-1"
                  checked={prefs.watch}
                  onChange={(e) =>
                    setPrefs((current) => ({ ...current, watch: e.target.checked }))
                  }
                />
                <label htmlFor="cookie-watch">
                  Hearted stories
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Keeps your watch list on this browser.
                  </span>
                </label>
              </div>
              <div className="flex items-start gap-2 text-foreground">
                <input
                  id="cookie-returns"
                  type="checkbox"
                  className="mt-1"
                  checked={prefs.returns}
                  onChange={(e) =>
                    setPrefs((current) => ({
                      ...current,
                      returns: e.target.checked,
                    }))
                  }
                />
                <label htmlFor="cookie-returns">
                  Return visits
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Records the days you open hastur while signed in, so we can
                    see who comes back.
                  </span>
                </label>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                className="btn-glass"
                onClick={() => finish({ watch: false, returns: false })}
              >
                No thanks
              </button>
              <button
                type="button"
                className="btn-amber"
                onClick={() => finish(prefs)}
              >
                Accept
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
