import { useServerFn } from '@tanstack/react-start'
import { useEffect } from 'react'
import { COOKIE_CHOICE_EVENT } from '#/components/shell/CookieNotice'
import { rememberReturnDay } from '#/lib/watchlist'
import { recordReturnVisitsFn } from '#/server/auth'

/** Syncs the return-visit cookie to the signed-in member when they allow it. */
export function ReturnVisits() {
  const record = useServerFn(recordReturnVisitsFn)

  useEffect(() => {
    let cancelled = false
    async function sync() {
      const days = rememberReturnDay()
      if (!days.length || cancelled) return
      try {
        await record({ data: { days } })
      } catch {
        /* signed out, or the visit table is not ready yet */
      }
    }
    void sync()
    const onChoice = () => {
      void sync()
    }
    window.addEventListener(COOKIE_CHOICE_EVENT, onChoice)
    return () => {
      cancelled = true
      window.removeEventListener(COOKIE_CHOICE_EVENT, onChoice)
    }
  }, [record])

  return null
}
