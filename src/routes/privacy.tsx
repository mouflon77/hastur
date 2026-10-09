import { createFileRoute, Link } from '@tanstack/react-router'
import { LegalPage } from '#/components/shell/LegalPage'

export const Route = createFileRoute('/privacy')({
  head: () => ({
    meta: [
      { title: 'Privacy · hastur' },
      {
        name: 'description',
        content: 'How hastur handles your data.',
      },
    ],
  }),
  component: PrivacyRoute,
})

function PrivacyRoute() {
  return (
    <LegalPage title="Privacy">
      <p>Last updated: 9 October 2026.</p>
      <p>
        hastur is operated with Frontier Tech Hub. This page explains what we
        collect when you use the product and request early access.
      </p>

      <h2>What we collect</h2>
      <p>
        <strong>Account data.</strong> If you sign up or are approved for early
        access, we store your email, optional profile name, and invite or
        membership details needed to run the product.
      </p>
      <p>
        <strong>Early access requests.</strong> When you request access we store
        your email and any Pump.fun, FOMO, or Pons profile links you submit so
        we can review the request.
      </p>
      <p>
        <strong>Sign-in.</strong> We use a session cookie to keep you signed in.
        Email login codes are short-lived and only used to verify it is you.
      </p>
      <p>
        <strong>Watch list.</strong> If you allow hearted stories, we store them
        in a first-party cookie on your browser. See the{' '}
        <Link to="/cookies">Cookie policy</Link>.
      </p>
      <p>
        <strong>Return visits.</strong> If you allow return visits, we store the
        days you open hastur while signed in, so we can see who comes back.
        That is covered in the <Link to="/cookies">Cookie policy</Link>.
      </p>

      <h2>What we do not do</h2>
      <p>
        We do not sell your personal data. We do not use advertising cookies or
        third-party tracking pixels on hastur.
      </p>

      <h2>Who we share with</h2>
      <p>
        We use service providers that help us send email and host the product.
        They only process data to provide those services for us.
      </p>

      <h2>Your choices</h2>
      <p>
        You can change cookie preferences any time from the footer or the{' '}
        <Link to="/cookies">Cookie policy</Link>. To ask about access, deletion,
        or correction of account data, contact us through Frontier Tech Hub.
      </p>

      <h2>Contact</h2>
      <p>
        Questions:{' '}
        <a href="https://frontiertechhub.com" target="_blank" rel="noreferrer">
          frontiertechhub.com
        </a>
        .
      </p>
    </LegalPage>
  )
}
