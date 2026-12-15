import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import { listAgentRunsFn, listAgentRunsPageFn, runAgentFn } from '#/server/agents'
import {
  GROK_ENABLED,
  type AgentId,
  type AgentRunResult,
  type AgentRunRow,
} from '#/modules/agents/types'
import { cn } from '#/lib/cn'

const AGENTS: Array<{ id: AgentId; label: string; blurb: string }> = [
  {
    id: 'news',
    label: 'News',
    blurb: 'One RSS feed each run, rotating the list. Cron: every 5m',
  },
  {
    id: 'reddit',
    label: 'Reddit',
    blurb: 'Rotates enabled Reddit RSS feeds. Cron: every 10m',
  },
  {
    id: 'youtube',
    label: 'YouTube',
    blurb: 'mostPopular chart → narratives. Cron: every 10m',
  },
  {
    id: 'x',
    label: 'X',
    blurb: '1 Recent Search / hour (saved strategy or Trends seed)',
  },
  {
    id: 'grok',
    label: 'Grok',
    blurb: GROK_ENABLED
      ? 'xAI discovery → X search strategies'
      : 'Off. Set GROK_ENABLED to turn it back on.',
  },
  {
    id: 'chain',
    label: 'Chain',
    blurb: 'pump.fun + Pons + rematch + prices',
  },
  {
    id: 'score',
    label: 'Scores',
    blurb: 'Six stalest live stories — Signal, Fringe, Velocity, R₀',
  },
]

export function AgentsPanel({
  initialRuns,
}: {
  initialRuns: AgentRunRow[]
}) {
  const [runs, setRuns] = useState(initialRuns)
  const runAgent = useServerFn(runAgentFn)
  const listRuns = useServerFn(listAgentRunsFn)
  const [pending, start] = useTransition()
  const [busy, setBusy] = useState<AgentId | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  function lastFor(agent: AgentId) {
    return runs.find((r) => r.agent === agent) ?? null
  }

  function onRun(agent: AgentId) {
    setBusy(agent)
    setMsg(null)
    start(async () => {
      try {
        const r = (await runAgent({ data: { agent } })) as AgentRunResult
        setMsg(
          r.ok
            ? `${agent}: fetched ${r.fetched} · saved ${r.saved} · narratives ${r.narratives} (${r.durationMs}ms)`
            : `${agent} failed: ${r.error ?? 'unknown'}`,
        )
        setRuns((await listRuns()) as AgentRunRow[])
      } catch (e) {
        setMsg(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(null)
      }
    })
  }

  return (
    <section className="panel space-y-4 p-5">
      <div>
        <h2 className="text-sm font-semibold">Agents</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Run each ingest agent alone. Results land in the activity log below.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {AGENTS.map((a) => {
          const last = lastFor(a.id)
          return (
            <div
              key={a.id}
              className="rounded-xl border border-white/10 bg-black/25 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">{a.label}</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {a.blurb}
                  </p>
                </div>
                <StatusPill ok={last?.ok} missing={!last} />
              </div>
              {last ? (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  Last ({formatWhen(last.started_at)}) · fetched {last.fetched} · saved {last.saved}
                  {' · narratives '}
                  {last.narratives}
                  {last.detail?.feed ? ` · ${String(last.detail.feed).slice(0, 48)}` : ''}
                  {last.error ? ` · ${last.error.slice(0, 120)}` : ''}
                </p>
              ) : (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  No runs yet
                </p>
              )}
              <button
                type="button"
                className="btn-glass mt-2 w-full text-xs"
                disabled={pending || (a.id === 'grok' && !GROK_ENABLED)}
                onClick={() => onRun(a.id)}
              >
                {a.id === 'grok' && !GROK_ENABLED
                  ? 'Off'
                  : busy === a.id
                    ? 'Running…'
                    : 'Run now'}
              </button>
            </div>
          )
        })}
      </div>
      {msg ? (
        <p className="text-xs text-muted-foreground">{msg}</p>
      ) : null}
    </section>
  )
}

const LOG_AGENTS: Array<{ id: AgentId | ''; label: string }> = [
  { id: '', label: 'All agents' },
  ...AGENTS.map((a) => ({ id: a.id, label: a.label })),
  { id: 'match', label: 'Match' },
]

export function ActivityLogPanel() {
  const listPage = useServerFn(listAgentRunsPageFn)
  const [page, setPage] = useState(1)
  const [agent, setAgent] = useState<AgentId | ''>('')
  const [whenInput, setWhenInput] = useState('')
  const [whenQuery, setWhenQuery] = useState('')
  const [board, setBoard] = useState<{
    runs: AgentRunRow[]
    total: number
    page: number
    pageSize: number
  } | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    const timer = setTimeout(() => setWhenQuery(whenInput.trim()), 300)
    return () => clearTimeout(timer)
  }, [whenInput])

  function load(
    p: number,
    filters: { agent: AgentId | ''; when: string } = { agent, when: whenQuery },
  ) {
    start(async () => {
      const next = await listPage({
        data: {
          page: p,
          pageSize: 20,
          agent: filters.agent,
          when: filters.when,
          tzOffsetMinutes: new Date().getTimezoneOffset(),
        },
      })
      setBoard(next)
      setPage(next.page)
    })
  }

  useEffect(() => {
    load(1, { agent, when: whenQuery })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when filters change
  }, [agent, whenQuery])

  const runs = board?.runs ?? []
  const total = board?.total ?? 0
  const pageSize = board?.pageSize ?? 20
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  const filtered = Boolean(agent || whenQuery)

  const pager = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-[11px] text-muted-foreground">
        Page {page} of {totalPages}
        {total > 0 ? ` · ${from}–${to} of ${total}` : ''}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-glass text-xs"
          disabled={pending || page <= 1}
          onClick={() => load(page - 1)}
        >
          Prev
        </button>
        <button
          type="button"
          className="btn-glass text-xs"
          disabled={pending || page >= totalPages}
          onClick={() => load(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )

  return (
    <section className="panel space-y-3 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Activity log</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Cron, manual runs, Pulse refresh, and manual coin matches · 20 per
            page
          </p>
        </div>
        <button
          type="button"
          className="btn-glass text-xs"
          disabled={pending}
          onClick={() => load(page)}
        >
          {pending ? 'Loading…' : 'Reload'}
        </button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[12rem] flex-1 space-y-1">
          <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
            When
          </span>
          <input
            type="search"
            value={whenInput}
            onChange={(event) => setWhenInput(event.target.value)}
            placeholder="Oct 9 or 10:44"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-brand/50"
          />
        </label>
        <label className="min-w-[10rem] space-y-1">
          <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
            Agent
          </span>
          <select
            value={agent}
            onChange={(event) => setAgent(event.target.value as AgentId | '')}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm outline-none focus:border-brand/50"
          >
            {LOG_AGENTS.map((option) => (
              <option key={option.id || 'all'} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {pager}
      {runs.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {pending
            ? 'Loading…'
            : filtered
              ? 'No activity matches that filter.'
              : 'No activity recorded yet.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead className="text-muted-foreground">
              <tr className="border-b border-white/10">
                <th className="py-2 pr-2 font-medium">When</th>
                <th className="py-2 pr-2 font-medium">Agent</th>
                <th className="py-2 pr-2 font-medium">Trigger</th>
                <th className="py-2 pr-2 font-medium">Status</th>
                <th className="py-2 pr-2 font-medium">Fetched</th>
                <th className="py-2 pr-2 font-medium">Saved</th>
                <th className="py-2 pr-2 font-medium">Narratives</th>
                <th className="py-2 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-white/5">
                  <td className="py-2 pr-2 whitespace-nowrap text-muted-foreground">
                    {formatWhen(r.started_at)}
                  </td>
                  <td className="py-2 pr-2 font-semibold uppercase">{r.agent}</td>
                  <td className="py-2 pr-2 text-muted-foreground">{r.trigger}</td>
                  <td className="py-2 pr-2">
                    <StatusPill ok={r.ok} />
                  </td>
                  <td className="py-2 pr-2 tabular-nums">{r.fetched}</td>
                  <td className="py-2 pr-2 tabular-nums">{r.saved}</td>
                  <td className="py-2 pr-2 tabular-nums">{r.narratives}</td>
                  <td className="py-2 max-w-[16rem] truncate text-muted-foreground">
                    {r.agent === 'match'
                      ? `$${String(r.detail.symbol ?? '')} · ${String(r.detail.narrative ?? '')}`
                      : (r.error ??
                        (r.triggered_by ? `by ${r.triggered_by}` : '—'))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pager}
    </section>
  )
}

function StatusPill({
  ok,
  missing,
}: {
  ok?: boolean
  missing?: boolean
}) {
  if (missing) {
    return (
      <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-muted-foreground">
        —
      </span>
    )
  }
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase',
        ok ? 'bg-signal/15 text-signal' : 'bg-brand/15 text-brand',
      )}
    >
      {ok ? 'ok' : 'fail'}
    </span>
  )
}

function formatWhen(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
