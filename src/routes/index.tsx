import { createFileRoute, redirect } from '@tanstack/react-router'
import { EarlyAccessForm } from '#/components/auth/EarlyAccessForm'
import { HasturLogo } from '#/components/brand/Hastur'
import { AppShell } from '#/components/shell/AppShell'
import { needsProfileHandle } from '#/lib/profileName'
import { getAdminSessionFn } from '#/server/auth'

export const Route = createFileRoute('/')({
  loader: async () => {
    const session = await getAdminSessionFn()
    if (needsProfileHandle(session)) {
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
        <div className="flex w-full max-w-md flex-col items-center text-center md:max-w-lg">
          <HasturLogo size="hero" />
          <p className="mt-10 text-2xl leading-[1.15] font-semibold tracking-tight text-foreground md:text-3xl md:leading-[1.12]">
            Find what the internet will care about next.
          </p>
          <div className="mt-8 w-full text-left">
            <EarlyAccessForm />
          </div>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted-foreground">
            Early access is invite only. Leave your email and a trading profile
            to request in.
          </p>
        </div>
      </main>
    </AppShell>
  )
}
