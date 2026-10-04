import { useEffect, useState } from 'react'
import {
  acceptCookies,
  declineCookies,
  readCookieChoice,
  type CookieChoice,
} from '#/lib/watchlist'

export const COOKIE_CHOICE_EVENT = 'hastur-cookies'

export function CookieNotice() {
  const [choice, setChoice] = useState<CookieChoice>('unknown')

  useEffect(() => {
    setChoice(readCookieChoice())
  }, [])

  if (choice !== 'unknown') return null

  function choose(next: CookieChoice) {
    if (next === 'yes') acceptCookies()
    else declineCookies()
    setChoice(next)
    window.dispatchEvent(new Event(COOKIE_CHOICE_EVENT))
  }

  return (
    <>
    <div className="h-28 shrink-0" aria-hidden="true" />
    <div
      role="dialog"
      aria-label="Cookie notice"
      className="fixed inset-x-0 bottom-0 z-[45] border-t border-white/10 bg-[#12141c]/95 px-4 py-4 shadow-[0_-12px_40px_rgba(0,0,0,0.45)] backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm leading-relaxed text-muted-foreground">
          A cookie on this browser remembers the stories you heart, so your
          watch list is still here next time. Admin sign-in uses a separate
          session cookie. We don’t use cookies for ads or tracking.
        </p>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="btn-glass" onClick={() => choose('no')}>
            No thanks
          </button>
          <button type="button" className="btn-amber" onClick={() => choose('yes')}>
            Accept
          </button>
        </div>
      </div>
    </div>
    </>
  )
}
