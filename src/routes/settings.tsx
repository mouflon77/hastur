import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { z } from 'zod'
import { AdminLoginPanel } from '#/components/settings/AdminLoginPanel'
import { AdminUsersPanel } from '#/components/settings/AdminUsersPanel'
import { MembersPanel } from '#/components/settings/MembersPanel'
import {
  ActivityLogPanel,
  AgentsPanel,
} from '#/components/settings/AgentsPanel'
import { MatchLabPanel } from '#/components/settings/MatchLabPanel'
import { SettingsForm } from '#/components/settings/SettingsForm'
import { RssFeedsPanel } from '#/components/settings/RssFeedsPanel'
import { TikTokApiStatusPanel } from '#/components/settings/TikTokApiStatusPanel'
import { AppShell } from '#/components/shell/AppShell'
import type { AdminSession } from '#/data/adminTypes'
import type { MatchBrain, LifecycleSettings } from '#/data/types'
import type { AgentRunRow } from '#/modules/agents/types'
import {
  getAdminSessionFn,
  logoutAdminFn,
} from '#/server/auth'
import { listAgentRunsFn } from '#/server/agents'
import { getMatchBrainFn } from '#/server/match'
import { getSettingsFn, updateSettingsFn } from '#/server/settings'
import { cn } from '#/lib/cn'

const settingsSearchSchema = z.object({
  tab: z
    .enum(['agents', 'matching', 'lifecycle', 'admins', 'members', 'api', 'rss'])
    .default('agents')
    .catch('agents'),
  reset: z.string().min(10).optional().catch(undefined),
})

type SettingsTab = z.infer<typeof settingsSearchSchema>['tab']

const TABS: Array<{ id: SettingsTab; label: string; hint: string }> = [
  { id: 'agents', label: 'Agents', hint: 'Run ingest · activity log' },
  { id: 'matching', label: 'Matching', hint: 'Match lab · teach AI' },
  { id: 'lifecycle', label: 'Lifecycle', hint: 'ATH / dust thresholds' },
  { id: 'members', label: 'Members', hint: 'Admins · members' },
  { id: 'api', label: 'API status', hint: 'TikTok / keys health' },
  { id: 'rss', label: 'News RSS', hint: 'Feeds · names · links' },
]

export const Route = createFileRoute('/settings')({
  validateSearch: settingsSearchSchema,
  loader: async () => {
    const session = await getAdminSessionFn()
    if (!session) return { session: null as AdminSession | null }
    if (session.role === 'member') {
      return {
        session,
        settings: null,
        matchBrain: null,
        agentRuns: [] as AgentRunRow[],
      }
    }
    const [settings, matchBrain, agentRuns] = await Promise.all([
      getSettingsFn(),
      getMatchBrainFn(),
      listAgentRunsFn(),
    ])
    return { session, settings, matchBrain, agentRuns }
  },
  head: () => ({
    meta: [
      { title: 'Settings · hastur' },
      {
        name: 'description',
        content: 'Admin settings — agents, match lab, lifecycle, and API status.',
      },
    ],
  }),
  component: SettingsPage,
})

function SettingsPage() {
  const data = Route.useLoaderData()
  const { tab: tabRaw } = Route.useSearch()
  const tab = tabRaw === 'admins' ? 'members' : tabRaw
  const navigate = useNavigate({ from: '/settings' })
  const { reset } = Route.useSearch()
  const [session, setSession] = useState<AdminSession | null>(data.session)
  const [settings, setSettings] = useState<LifecycleSettings | null>(
    data.session && data.session.role !== 'member' ? data.settings! : null,
  )
  const [matchBrain, setMatchBrain] = useState<MatchBrain | null>(
    data.session && data.session.role !== 'member' ? data.matchBrain! : null,
  )
  const [agentRuns, setAgentRuns] = useState<AgentRunRow[]>(
    data.session ? (data.agentRuns ?? []) : [],
  )

  const save = useServerFn(updateSettingsFn)
  const logout = useServerFn(logoutAdminFn)
  const loadSettings = useServerFn(getSettingsFn)
  const loadBrain = useServerFn(getMatchBrainFn)
  const loadRuns = useServerFn(listAgentRunsFn)
  const [pending, start] = useTransition()

  async function hydrateAfterLogin(next: AdminSession) {
    setSession(next)
    if (next.role === 'member') {
      setSettings(null)
      setMatchBrain(null)
      setAgentRuns([])
      return
    }
    const [s, b, runs] = await Promise.all([
      loadSettings(),
      loadBrain(),
      loadRuns(),
    ])
    setSettings(s)
    setMatchBrain(b)
    setAgentRuns(runs)
  }

  function setTab(next: SettingsTab) {
    navigate({ search: (prev) => ({ ...prev, tab: next }) })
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
              Admin-only. Agents, matching, lifecycle, admins, and API health.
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
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    await logout()
                    setSession(null)
                    setSettings(null)
                    setMatchBrain(null)
                    setAgentRuns([])
                  })
                }
              >
                Sign out
              </button>
            </div>
          ) : null}
        </div>

        {!session ? (
          <AdminLoginPanel
            resetToken={reset}
            onLoggedIn={(s) => {
              navigate({ search: (prev) => ({ ...prev, reset: undefined }) })
              void hydrateAfterLogin(s)
            }}
          />
        ) : session.role === 'member' ? (
          <div className="panel mx-auto mt-10 max-w-lg space-y-3 p-6">
            <h2 className="text-sm font-semibold">Member access</h2>
            <p className="text-sm text-muted-foreground">
              Signed in as {session.email}. Members can view coins and the
              multi-column board on Pulse. Settings stay with admins.
            </p>
          </div>
        ) : settings && matchBrain ? (
          <div className="mt-8 space-y-6">
            <div className="flex flex-wrap gap-2 border-b border-white/8 pb-3">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.hint}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors',
                    tab === t.id
                      ? 'border-brand/40 bg-brand/15 text-brand'
                      : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'agents' ? (
              <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
                <div className="space-y-6">
                  <AgentsPanel initialRuns={agentRuns} />
                  <ActivityLogPanel />
                </div>
                <aside className="panel h-fit space-y-3 p-5">
                  <h2 className="text-sm font-semibold">Cron map</h2>
                  <p className="text-xs text-muted-foreground">
                    Three Worker crons. Each one is its own run, so coins,
                    posts, and scores do not take turns inside a single job.
                  </p>
                  <ul className="space-y-2 text-xs text-muted-foreground">
                    <li>Posts · every 5m, news and YouTube alternating</li>
                    <li>Coins · every 2m</li>
                    <li>Scores · every 10m, six stalest live stories</li>
                    <li>X · once an hour on the posts run. Grok is off.</li>
                  </ul>
                  <p className="text-[11px] text-muted-foreground">
                    Use Agents → Run now to test without waiting for cron.
                    Manual coin matches also appear in the activity log and
                    teach the match brain.
                  </p>
                </aside>
              </div>
            ) : null}

            {tab === 'matching' ? (
              <MatchLabPanel initial={matchBrain} />
            ) : null}

            {tab === 'lifecycle' ? (
              <SettingsForm
                initial={settings}
                onSave={async (patch) => {
                  await save({ data: patch })
                }}
              />
            ) : null}

            {tab === 'members' ? (
              <div className="space-y-6">
                <AdminUsersPanel session={session} />
                <MembersPanel />
              </div>
            ) : null}

            {tab === 'api' ? <TikTokApiStatusPanel /> : null}

            {tab === 'rss' ? <RssFeedsPanel /> : null}
          </div>
        ) : null}
      </main>
    </AppShell>
  )
}
