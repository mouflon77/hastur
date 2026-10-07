import { Link } from '@tanstack/react-router'
import { openCookiePreferences } from '#/components/shell/CookieNotice'

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-white/8 bg-black/20 px-4 py-8 md:px-6">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
        <nav className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <Link
            to="/privacy"
            className="transition-colors hover:text-foreground"
          >
            Privacy
          </Link>
          <Link to="/terms" className="transition-colors hover:text-foreground">
            Terms
          </Link>
          <Link
            to="/cookies"
            className="transition-colors hover:text-foreground"
          >
            Cookies
          </Link>
          <button
            type="button"
            className="transition-colors hover:text-foreground"
            onClick={() => openCookiePreferences()}
          >
            Cookie preferences
          </button>
        </nav>
        <p className="text-xs text-muted-foreground">
          Powered by{' '}
          <a
            href="https://frontiertechhub.com"
            target="_blank"
            rel="noreferrer"
            className="text-brand underline-offset-2 hover:underline"
          >
            Frontier Tech Hub
          </a>
        </p>
      </div>
    </footer>
  )
}
