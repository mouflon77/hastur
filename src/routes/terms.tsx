import { createFileRoute, Link } from '@tanstack/react-router'
import { LegalPage } from '#/components/shell/LegalPage'

export const Route = createFileRoute('/terms')({
  head: () => ({
    meta: [
      { title: 'Terms · hastur' },
      {
        name: 'description',
        content: 'Terms of use for hastur.',
      },
    ],
  }),
  component: TermsRoute,
})

function TermsRoute() {
  return (
    <LegalPage title="Terms">
      <p>Last updated: 7 October 2026.</p>
      <p>
        By using hastur you agree to these terms. If you do not agree, do not
        use the product.
      </p>

      <h2>The product</h2>
      <p>
        hastur is an early, invite-only beta. Features can change, break, or go
        away without notice. Information on Pulse is for attention and research
        context. It is not financial advice and not a recommendation to buy or
        sell anything.
      </p>

      <h2>Accounts</h2>
      <p>
        You need an invite or an approved early access request to create an
        account. Keep your login details to yourself. We may suspend or remove
        access if the product is abused or these terms are broken.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Do not scrape, attack, or reverse engineer the service in a way that
        harms other users or the platform. Do not use hastur for anything
        illegal.
      </p>

      <h2>Content</h2>
      <p>
        Lore, news, and coin data may come from third parties. We do not
        guarantee accuracy, completeness, or that a matched coin is related to a
        story in the way you expect.
      </p>

      <h2>Privacy</h2>
      <p>
        How we handle data is described in our{' '}
        <Link to="/privacy">Privacy</Link> policy and{' '}
        <Link to="/cookies">Cookie policy</Link>.
      </p>

      <h2>Liability</h2>
      <p>
        The service is provided as is. To the fullest extent allowed by law, we
        are not liable for losses from trading decisions, downtime, or reliance
        on Pulse content.
      </p>

      <h2>Contact</h2>
      <p>
        Operated with{' '}
        <a href="https://frontiertechhub.com" target="_blank" rel="noreferrer">
          Frontier Tech Hub
        </a>
        .
      </p>
    </LegalPage>
  )
}
