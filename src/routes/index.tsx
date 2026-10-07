import { createFileRoute, redirect } from '@tanstack/react-router'
import { EarlyAccessForm } from '#/components/auth/EarlyAccessForm'
import { HasturLogo } from '#/components/brand/Hastur'
import { AppShell } from '#/components/shell/AppShell'
import { getAdminSessionFn } from '#/server/auth'

export const Route = createFileRoute('/')({
  loader: async () => {
    const session = await getAdminSessionFn()
    if (session?.role === 'member' && !session.name) {
      throw redirect({ to: '/login' })
    }
    if (session && !session.onboarded) {
      throw redirect({ to: '/onboarding' })
    }
    if (session) throw redirect({ to: '/pulse' })
    return null
  },
  head: () => ({
    meta: [
      { title: 'hastur' },
      {
        name: 'description',
        content: 'Request early access to hastur.',
      },
    ],
  }),
  component: HomePage,
})

function HomePage() {
  return (
    <AppShell>
      <main className="relative flex flex-1 flex-col items-center justify-center px-4 py-16 md:px-6 md:py-24">
        <div className="flex w-full max-w-lg flex-col items-center text-center">
          <HasturLogo className="scale-125 drop-shadow-[0_0_18px_rgba(251,202,55,0.35)]" />
          <p className="mt-8 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Find what the internet will care about next. Early access is invite
            only — leave your email and a trading profile to request in.
          </p>
          <div className="w-full text-left">
            <EarlyAccessForm />
          </div>
        </div>
      </main>
    </AppShell>
  )
}
