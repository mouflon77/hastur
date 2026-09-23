import { createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { MatchLabPanel } from '#/components/settings/MatchLabPanel'
import { SettingsForm } from '#/components/settings/SettingsForm'
import { TikTokApiStatusPanel } from '#/components/settings/TikTokApiStatusPanel'
import { AppShell } from '#/components/shell/AppShell'
import { runChainPassFn } from '#/server/lifecycle'
import { getMatchBrainFn } from '#/server/match'
import { getSettingsFn, updateSettingsFn } from '#/server/settings'

export const Route = createFileRoute('/settings')({
  loader: async () => {
    const [settings, matchBrain] = await Promise.all([
      getSettingsFn(),
      getMatchBrainFn(),
    ])
    return { settings, matchBrain }
  },
  head: () => ({
    meta: [
      { title: 'Settings · hastur' },
      {
        name: 'description',
        content: 'Match lab, lifecycle thresholds, and API status.',
      },
    ],
  }),
  component: SettingsPage,
})

function SettingsPage() {
  const { settings, matchBrain } = Route.useLoaderData()
  const save = useServerFn(updateSettingsFn)
  const chainPass = useServerFn(runChainPassFn)
  const [pending, start] = useTransition()
  const [result, setResult] = useState<string | null>(null)

  return (
    <AppShell>
      <main className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Settings</h1>
        <p className="mt-3 max-w-2xl text-base text-muted-foreground">
          Match lab (lore ↔ coins), lifecycle, and API health. Chain pass every 15
          minutes rematches with your brief + learned examples.
        </p>

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_280px]">
          <div className="space-y-6">
            <MatchLabPanel initial={matchBrain} />
            <SettingsForm
              initial={settings}
              onSave={async (patch) => {
                await save({ data: patch })
              }}
            />
            <TikTokApiStatusPanel />
          </div>
          <aside className="panel h-fit space-y-3 p-5">
            <h2 className="text-sm font-semibold">Alchemy chain pass</h2>
            <p className="text-xs text-muted-foreground">
              Ingest launches, rematch with Match lab brain, then price ticks / ATH /
              dust.
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await chainPass()
                  setResult(
                    `Launches ${r.launches} (pump ${r.pumpfun} · pons ${r.pons}) · linked ${r.linked} · graduated ${r.graduated} · ticked ${r.ticked} · dusted ${r.dusted}`,
                  )
                })
              }
              className="btn-glass w-full"
            >
              {pending ? 'Running…' : 'Run chain pass now'}
            </button>
            {result ? <p className="text-xs text-muted-foreground">{result}</p> : null}
          </aside>
        </div>
      </main>
    </AppShell>
  )
}
