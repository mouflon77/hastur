import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { ProfileAuth } from '#/components/auth/ProfileAuth'
import { AppShell } from '#/components/shell/AppShell'
import { getAdminSessionFn } from '#/server/auth'

export const Route = createFileRoute('/login')({
  loader: async () => {
    const session = await getAdminSessionFn()
    if (session && (session.role !== 'member' || session.name)) {
      throw redirect({ to: '/pulse' })
    }
    return { session }
  },
  head: () => ({
    meta: [
      { title: 'Sign up · hastur' },
      {
        name: 'description',
        content: 'Sign up or log in to hastur, then choose a unique profile name.',
      },
    ],
  }),
  component: LoginPage,
})

function LoginPage() {
  const { session } = Route.useLoaderData()
  const navigate = useNavigate()

  return (
    <AppShell>
      <main className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
        <ProfileAuth
          session={session}
          onDone={() => {
            void navigate({ to: '/pulse' })
          }}
        />
      </main>
    </AppShell>
  )
}
