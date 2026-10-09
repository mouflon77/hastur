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
      <p>Last updated: 9 October 2026.</p>
      <p>
        This explains the cookies hastur uses and how to change your choice.
        More on personal data is in our <Link to="/privacy">Privacy</Link>{' '}
        policy.
      </p>

      <h2>Cookies we use</h2>
      <p>
        <strong>Hearted stories (optional).</strong> If you leave this on, we
        set a first-party cookie that remembers stories you heart on this
        browser. Turning it off clears that cookie.
      </p>
      <p>
        <strong>Return visits (optional).</strong> If you leave this on, a
        first-party cookie stores the days you open hastur on this browser.
        When you are signed in as a member, those days are saved with your
        account so we can see whether people come back. Turning it off clears
        the cookie on this browser and stops new days from being saved. Days
        already stored with your account stay, so early-access stats remain
        accurate.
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
        You can turn hearted stories and return visits on or off any time. Use
        the button below or Cookie preferences in the footer. No thanks turns
        both off.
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
