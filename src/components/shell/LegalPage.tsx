import type { ReactNode } from 'react'
import { AppShell } from '#/components/shell/AppShell'

export function LegalPage({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <AppShell>
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 md:px-6 md:py-16">
        <h1 className="text-3xl font-bold tracking-tight text-foreground md:text-4xl">
          {title}
        </h1>
        <div className="mt-8 space-y-5 text-sm leading-relaxed text-muted-foreground [&_a]:text-brand [&_a]:underline-offset-2 hover:[&_a]:underline [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground [&_strong]:text-foreground/90">
          {children}
        </div>
      </main>
    </AppShell>
  )
}
