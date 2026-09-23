import { createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { AdminLoginPanel } from '#/components/settings/AdminLoginPanel'
import { AdminUsersPanel } from '#/components/settings/AdminUsersPanel'
import { MatchLabPanel } from '#/components/settings/MatchLabPanel'
import { SettingsForm } from '#/components/settings/SettingsForm'
import { TikTokApiStatusPanel } from '#/components/settings/TikTokApiStatusPanel'
import { AppShell } from '#/components/shell/AppShell'
import type { AdminSession } from '#/data/adminTypes'
import type { MatchBrain, LifecycleSettings } from '#/data/types'
import {
  getAdminSessionFn,
  logoutAdminFn,
} from '#/server/auth'
import { runChainPassFn } from '#/server/lifecycle'
import { getMatchBrainFn } from '#/server/match'
import { getSettingsFn, updateSettingsFn } from '#/server/settings'

export const Route = createFileRoute('/settings')({
  loader: async () => {
    const session = await getAdminSessionFn()
    if (!session) return { session: null as AdminSession | null }
    const [settings, matchBrain] = await Promise.all([
      getSettingsFn(),
      getMatchBrainFn(),
    ])
    return { session, settings, matchBrain }
  },
  head: () => ({
    meta: [
      { title: 'Settings · hastur' },
      {
        name: 'description',
        content: 'Admin settings — match lab, lifecycle, and API status.',
      },
    ],
  }),
  component: SettingsPage,
})

function SettingsPage() {
  const data = Route.useLoaderData()
  const [session, setSession] = useState<AdminSession | null>(data.session)
  const [settings, setSettings] = useState<LifecycleSettings | null>(
    data.session ? data.settings! : null,
  )
  const [matchBrain, setMatchBrain] = useState<MatchBrain | null>(
    data.session ? data.matchBrain! : null,
  )

  const save = useServerFn(updateSettingsFn)
  const chainPass = useServerFn(runChainPassFn)
  const logout = useServerFn(logoutAdminFn)
  const loadSettings = useServerFn(getSettingsFn)
  const loadBrain = useServerFn(getMatchBrainFn)
  const [pending, start] = useTransition()
  const [result, setResult] = useState<string | null>(null)

  async function hydrateAfterLogin(next: AdminSession) {
    setSession(next)
    const [s, b] = await Promise.all([loadSettings(), loadBrain()])
    setSettings(s)
    setMatchBrain(b)
  }

  return (
    <AppShell>
      <main className="mx-auto max-w-7xl px-4 py-10 md:px-6 md:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold tracking-tight md:text-5xl">
              Settings
            </h1>
            <p className="mt-3 max-w-2xl text-base text-muted-foreground">
              Admin-only. Match lab, lifecycle, API health, and allowlisted users.
            </p>
          </div>
          {session ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-muted-foreground">
                {session.email} · {session.role}
              </p>
              <button
                type="button"
                className="btn-glass text-xs"
                onClick={() =>
                  start(async () => {
                    await logout()
                    setSession(null)
                    setSettings(null)
                    setMatchBrain(null)
                  })
                }
              >
                Sign out
              </button>
            </div>
          ) : null}
        </div>

        {!session ? (
          <AdminLoginPanel onLoggedIn={(s) => void hydrateAfterLogin(s)} />
        ) : settings && matchBrain ? (
          <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_280px]">
            <div className="space-y-6">
              <AdminUsersPanel session={session} />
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
                Ingest launches, rematch with Match lab brain, then price ticks /
                ATH / dust.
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
              {result ? (
                <p className="text-xs text-muted-foreground">{result}</p>
              ) : null}
            </aside>
          </div>
        ) : null}
      </main>
    </AppShell>
  )
}
