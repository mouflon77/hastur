import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { OnboardingForm } from '#/components/auth/OnboardingForm'
import { FaqList } from '#/components/shell/FaqList'
import { AppShell } from '#/components/shell/AppShell'
import { needsProfileHandle } from '#/lib/profileName'
import { getAdminSessionFn, getMyOnboardingFn } from '#/server/auth'

export const Route = createFileRoute('/onboarding')({
  loader: async () => {
    const session = await getAdminSessionFn()
    if (!session || needsProfileHandle(session)) throw redirect({ to: '/login' })
    if (session.onboarded) throw redirect({ to: '/pulse' })
    const answers = await getMyOnboardingFn()
    return { answers }
  },
  head: () => ({
    meta: [
      { title: 'Onboarding · hastur' },
      {
        name: 'description',
        content: 'A few questions so hastur can learn how you trade.',
      },
    ],
  }),
  component: OnboardingPage,
})

function OnboardingPage() {
  const { answers } = Route.useLoaderData()
  const navigate = useNavigate()

  return (
    <AppShell>
      <main className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
        <OnboardingForm
          initial={answers}
          onDone={() => {
            void navigate({ to: '/pulse' })
          }}
        />
        <section className="mx-auto mt-14 max-w-xl">
          <h2 className="text-xl font-bold tracking-tight">FAQ</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Development is ongoing. A feature described here might not be on
            your account yet.
          </p>
          <div className="mt-4">
            <FaqList />
          </div>
        </section>
      </main>
    </AppShell>
  )
}
