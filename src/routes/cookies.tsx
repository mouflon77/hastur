import { createFileRoute, Link } from '@tanstack/react-router'
import { openCookiePreferences } from '#/components/shell/CookieNotice'
import { LegalPage } from '#/components/shell/LegalPage'

export const Route = createFileRoute('/cookies')({
  head: () => ({
    meta: [
      { title: 'Cookies · hastur' },
      {
        name: 'description',
        content: 'Cookie policy and preferences for hastur.',
      },
    ],
  }),
  component: CookiesRoute,
})

function CookiesRoute() {
  return (
    <LegalPage title="Cookies">
      <p>Last updated: 7 October 2026.</p>
      <p>
        This explains the cookies hastur uses and how to change your choice.
        More on personal data is in our <Link to="/privacy">Privacy</Link>{' '}
        policy.
      </p>

      <h2>Cookies we use</h2>
      <p>
        <strong>Watch list (optional).</strong> If you Accept, we set a
        first-party cookie that remembers stories you heart on this browser. If
        you choose No thanks, that cookie is not set and any existing watch list
        cookie is cleared.
      </p>
      <p>
        <strong>Sign-in session.</strong> When you log in, a separate session
        cookie keeps your account signed in. That is required for the product to
        work and is not used for ads.
      </p>

      <h2>What we do not use</h2>
      <p>
        We do not use advertising cookies, cross-site tracking cookies, or
        analytics beacons for ads.
      </p>

      <h2>Your preferences</h2>
      <p>
        You can accept or decline the optional watch list cookie any time. Your
        current choice can be changed with the button below or from Cookie
        preferences in the footer.
      </p>
      <p>
        <button
          type="button"
          className="btn-amber text-xs"
          onClick={() => openCookiePreferences()}
        >
          Update cookie preferences
        </button>
      </p>
    </LegalPage>
  )
}
