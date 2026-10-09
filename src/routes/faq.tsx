import { createFileRoute } from '@tanstack/react-router'
import { FaqList } from '#/components/shell/FaqList'
import { AppShell } from '#/components/shell/AppShell'

export const Route = createFileRoute('/faq')({
  head: () => ({
    meta: [
      { title: 'FAQ · hastur' },
      {
        name: 'description',
        content:
          'What hastur is, and how Signal, Fringe, Velocity, R₀, and Bridge work.',
      },
    ],
  }),
  component: FaqPage,
})

function FaqPage() {
  return (
    <AppShell>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 md:px-6 md:py-14">
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">FAQ</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Development is ongoing. A feature described here might not be on your
          account yet.
        </p>
        <div className="mt-8">
          <FaqList />
        </div>
      </main>
    </AppShell>
  )
}
