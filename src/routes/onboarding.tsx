import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { OnboardingForm } from '#/components/auth/OnboardingForm'
import { AppShell } from '#/components/shell/AppShell'
import { getAdminSessionFn, getMyOnboardingFn } from '#/server/auth'

export const Route = createFileRoute('/onboarding')({
  loader: async () => {
    const session = await getAdminSessionFn()
    if (!session) throw redirect({ to: '/login' })
    if (session.role !== 'member') throw redirect({ to: '/pulse' })
    if (!session.name) throw redirect({ to: '/login' })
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
      </main>
    </AppShell>
  )
}
