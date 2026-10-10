import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { z } from 'zod'
import { AdminUsersPanel } from '#/components/settings/AdminUsersPanel'
import { AccessRequestsPanel } from '#/components/settings/AccessRequestsPanel'
import { InviteCodesPanel } from '#/components/settings/InviteCodesPanel'
import { MembersPanel } from '#/components/settings/MembersPanel'
import {
  ActivityLogPanel,
  AgentsPanel,
} from '#/components/settings/AgentsPanel'
import { MatchLabPanel } from '#/components/settings/MatchLabPanel'
import { SettingsForm } from '#/components/settings/SettingsForm'
import { RssFeedsPanel } from '#/components/settings/RssFeedsPanel'
import { AnalyticsPanel } from '#/components/settings/AnalyticsPanel'
import { OnboardingCharts } from '#/components/settings/OnboardingCharts'
import { SettingsSection } from '#/components/settings/SettingsSection'
import { TikTokApiStatusPanel } from '#/components/settings/TikTokApiStatusPanel'
import { AppShell } from '#/components/shell/AppShell'
import { isAdvisorRole, type AdminSession } from '#/data/adminTypes'
import { needsProfileHandle } from '#/lib/profileName'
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
    .enum([
      'analytics',
      'agents',
      'matching',
      'lifecycle',
      'admins',
      'members',
      'onboarding',
      'api',
      'rss',
    ])
    .default('agents')
    .catch('agents'),
  view: z.enum(['tokens', 'onboarding']).optional().catch(undefined),
  reset: z.string().min(10).optional().catch(undefined),
})

type SettingsTab = z.infer<typeof settingsSearchSchema>['tab']

const TABS: Array<{ id: SettingsTab; label: string; hint: string }> = [
  { id: 'analytics', label: 'Analytics', hint: 'Tokens · onboarding' },
  { id: 'agents', label: 'Agents', hint: 'Run ingest · activity log' },
  { id: 'matching', label: 'Matching', hint: 'Match Lab · training rules' },
  { id: 'lifecycle', label: 'Lifecycle', hint: 'ATH / dust thresholds' },
  { id: 'members', label: 'Members', hint: 'Admins · members' },
  { id: 'api', label: 'API status', hint: 'TikTok / keys health' },
  { id: 'rss', label: 'News RSS', hint: 'Feeds · names · links' },
]

export const Route = createFileRoute('/settings')({
  validateSearch: settingsSearchSchema,
  loader: async () => {
    const session = await getAdminSessionFn()
    if (!session || session.role === 'member') {
      throw redirect({ to: session ? '/pulse' : '/login' })
    }
    if (needsProfileHandle(session)) throw redirect({ to: '/login' })
    if (isAdvisorRole(session.role)) {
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
      { title: 'Admin · hastur' },
      {
        name: 'description',
        content: 'Admin — analytics, agents, match lab, lifecycle, and API status.',
      },
    ],
  }),
  component: SettingsPage,
})

function SettingsPage() {
  const data = Route.useLoaderData()
  const { tab: tabRaw, view: viewRaw } = Route.useSearch()
  const navigate = useNavigate({ from: '/settings' })
  const [session] = useState<AdminSession>(data.session)
  const advisor = isAdvisorRole(session.role)
  const [settings] = useState<LifecycleSettings | null>(data.settings)
  const [matchBrain] = useState<MatchBrain | null>(data.matchBrain)
  const [agentRuns] = useState<AgentRunRow[]>(data.agentRuns)
  const visibleTabs = advisor
    ? TABS.filter((item) => item.id === 'analytics' || item.id === 'members')
    : TABS
  const tab =
    advisor && tabRaw !== 'members'
      ? 'analytics'
      : tabRaw === 'admins'
        ? 'members'
        : tabRaw === 'onboarding'
          ? 'analytics'
          : tabRaw
  const analyticsView =
    advisor || tabRaw === 'onboarding' || viewRaw === 'onboarding'
      ? 'onboarding'
      : 'tokens'

  const save = useServerFn(updateSettingsFn)
  const logout = useServerFn(logoutAdminFn)
  const [pending, start] = useTransition()

  function setTab(next: SettingsTab) {
    navigate({
      search: (prev) => ({
        ...prev,
        tab: next,
        view:
          next === 'analytics'
            ? advisor
              ? 'onboarding'
              : (prev.view ?? 'tokens')
            : prev.view,
      }),
    })
  }

  function setAnalyticsView(next: 'tokens' | 'onboarding') {
    navigate({
      search: (prev) => ({ ...prev, tab: 'analytics', view: next }),
    })
  }

  return (
    <AppShell>
      <main className="mx-auto w-full min-w-0 max-w-7xl px-4 py-8 md:px-6 md:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight md:text-5xl">
              Admin
            </h1>
            <p className="mt-3 max-w-2xl text-sm text-muted-foreground md:text-base">
              {advisor
                ? 'Onboarding answers, and invite codes you can generate or copy.'
                : 'Analytics, agents, matching, lifecycle, members, and API health.'}
            </p>
          </div>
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
                  void navigate({ to: '/pulse' })
                })
              }
            >
              Sign out
            </button>
          </div>
        </div>

        <div className="mt-8 min-w-0 space-y-6">
            <div className="-mx-4 flex max-w-full min-w-0 gap-2 overflow-x-auto border-b border-white/8 px-4 pb-3 md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
              {visibleTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.hint}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold tracking-wide transition-colors',
                    tab === t.id
                      ? 'border-brand/40 bg-brand/15 text-brand'
                      : 'border-white/10 bg-black/25 text-muted-foreground hover:border-white/20 hover:text-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === 'analytics' ? (
              <div className="space-y-4">
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {(advisor
                    ? (['onboarding'] as const)
                    : (['tokens', 'onboarding'] as const)
                  ).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setAnalyticsView(item)}
                      className={cn(
                        'shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold tracking-wide capitalize',
                        analyticsView === item
                          ? 'border-brand/40 bg-brand/15 text-brand'
                          : 'border-white/10 bg-black/25 text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                {analyticsView === 'tokens' && !advisor ? <AnalyticsPanel /> : null}
                {analyticsView === 'onboarding' ? <OnboardingCharts /> : null}
              </div>
            ) : null}

            {tab === 'agents' && !advisor ? (
              <div className="grid min-w-0 gap-6 lg:grid-cols-[1fr_280px]">
                <div className="min-w-0 space-y-6">
                  <AgentsPanel initialRuns={agentRuns} />
                  <ActivityLogPanel />
                </div>
                <aside className="panel h-fit space-y-3 p-5">
                  <h2 className="text-sm font-semibold">Cron map</h2>
                  <p className="text-xs text-muted-foreground">
                    Three Worker crons. Coins, posts, and scores each have
                    their own run. News is on every posts run.
                  </p>
                  <ul className="space-y-2 text-xs text-muted-foreground">
                    <li>News · every 5m, one RSS feed, then the next feed</li>
                    <li>YouTube · every 10m, on the posts run</li>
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

            {tab === 'matching' && matchBrain ? (
              <MatchLabPanel initial={matchBrain} />
            ) : null}

            {tab === 'lifecycle' && settings ? (
              <SettingsForm
                initial={settings}
                onSave={async (patch) => {
                  await save({ data: patch })
                }}
              />
            ) : null}

            {tab === 'members' ? (
              <div className="space-y-3">
                {advisor ? null : (
                  <>
                    <SettingsSection
                      title="Admin users"
                      hint="Allowlisted admins. Only a super admin can change this list."
                    >
                      <AdminUsersPanel session={session} />
                    </SettingsSection>
                    <SettingsSection
                      title="Early access requests"
                      hint="Any admin can approve or decline. Approve adds them as a member and emails them."
                    >
                      <AccessRequestsPanel />
                    </SettingsSection>
                    <SettingsSection
                      title="Members"
                      hint="Anyone you add here gets early access by email. They can see tokens, coins, and the board."
                    >
                      <MembersPanel />
                    </SettingsSection>
                  </>
                )}
                <SettingsSection
                  title="Invite codes"
                  hint={
                    advisor
                      ? 'Generate codes and copy them. New, copied, and used stay on their own tabs.'
                      : 'Any admin can generate codes. New, copied, and used sit on their own tabs.'
                  }
                >
                  <InviteCodesPanel />
                </SettingsSection>
              </div>
            ) : null}

            {tab === 'api' ? <TikTokApiStatusPanel /> : null}

            {tab === 'rss' ? <RssFeedsPanel /> : null}
        </div>
      </main>
    </AppShell>
  )
}
