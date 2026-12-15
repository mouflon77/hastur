import { dbAll, dbFirst, dbRun, getDb, newId, nowIso, toJson } from '#/data/db'
import {
  memoryInsertAgentRun,
  memoryListAgentRuns,
  memoryListActiveGrokStrategies,
  memoryReplaceGrokStrategies,
} from '#/data/memory'
import type {
  AgentId,
  AgentRunResult,
  AgentRunRow,
  AgentTrigger,
  GrokStrategy,
} from '#/modules/agents/types'

export async function recordAgentRun(input: {
  agent: AgentId
  trigger: AgentTrigger
  result: AgentRunResult
  triggeredBy?: string | null
  startedAt: string
}): Promise<void> {
  const row = {
    id: newId(),
    agent: input.agent,
    trigger: input.trigger,
    started_at: input.startedAt,
    finished_at: nowIso(),
    ok: input.result.ok ? 1 : 0,
    fetched: input.result.fetched,
    saved: input.result.saved,
    narratives: input.result.narratives,
    duration_ms: input.result.durationMs,
    error: input.result.error ?? null,
    detail_json: toJson(input.result.detail ?? {}),
    triggered_by: input.triggeredBy ?? null,
  }

  const db = await getDb()
  if (!db) {
    memoryInsertAgentRun({
      ...row,
      ok: Boolean(row.ok),
      detail: input.result.detail ?? {},
    })
    return
  }

  await dbRun(
    db,
    `INSERT INTO agent_runs
      (id, agent, trigger, started_at, finished_at, ok, fetched, saved, narratives,
       duration_ms, error, detail_json, triggered_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id,
      row.agent,
      row.trigger,
      row.started_at,
      row.finished_at,
      row.ok,
      row.fetched,
      row.saved,
      row.narratives,
      row.duration_ms,
      row.error,
      row.detail_json,
      row.triggered_by,
    ],
  )
  await pruneAgentRuns(db)
}

/** Keep the newest rows. One batch delete when the table crosses the ceiling. */
const AGENT_RUN_CEILING = 20_000
const AGENT_RUN_KEEP = 15_000

async function pruneAgentRuns(db: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  const counted = await dbFirst<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM agent_runs`,
  )
  const total = Number(counted?.c ?? 0)
  if (total <= AGENT_RUN_CEILING) return
  const drop = total - AGENT_RUN_KEEP
  await dbRun(
    db,
    `DELETE FROM agent_runs
     WHERE id IN (
       SELECT id FROM (
         SELECT id FROM agent_runs ORDER BY started_at ASC LIMIT ?
       )
     )`,
    [drop],
  )
}

export async function listAgentRuns(limit = 50): Promise<AgentRunRow[]> {
  const db = await getDb()
  if (!db) {
    const all = memoryListAgentRuns(500)
    const latestByAgent = new Map<AgentId, AgentRunRow>()
    for (const r of all) {
      if (!latestByAgent.has(r.agent)) latestByAgent.set(r.agent, r)
    }
    const recent = all.slice(0, limit)
    const seenIds = new Set(recent.map((r) => r.id))
    for (const r of latestByAgent.values()) {
      if (!seenIds.has(r.id)) recent.push(r)
    }
    return recent.sort((a, b) => b.started_at.localeCompare(a.started_at))
  }

  // Fetch the latest run per agent using the (agent, started_at DESC) index,
  // plus the recent overall runs so the AgentsPanel cards never miss an agent.
  const [perAgentRows, recentPage] = await Promise.all([
    dbAll<{
      id: string
      agent: string
      trigger: string
      started_at: string
      finished_at: string | null
      ok: number
      fetched: number
      saved: number
      narratives: number
      duration_ms: number
      error: string | null
      detail_json: string
      triggered_by: string | null
    }>(
      db,
      `SELECT a.*
       FROM agent_runs a
       INNER JOIN (
         SELECT agent, MAX(started_at) AS max_started
         FROM agent_runs
         GROUP BY agent
       ) latest ON a.agent = latest.agent AND a.started_at = latest.max_started`,
    ),
    listAgentRunsPage({ page: 1, pageSize: limit }),
  ])

  const mappedPerAgent: AgentRunRow[] = perAgentRows.map((r) => ({
    id: r.id,
    agent: r.agent as AgentId,
    trigger: r.trigger as AgentTrigger,
    started_at: r.started_at,
    finished_at: r.finished_at,
    ok: Boolean(r.ok),
    fetched: Number(r.fetched) || 0,
    saved: Number(r.saved) || 0,
    narratives: Number(r.narratives) || 0,
    duration_ms: Number(r.duration_ms) || 0,
    error: r.error,
    detail: parseDetail(r.detail_json),
    triggered_by: r.triggered_by,
  }))

  const byId = new Map<string, AgentRunRow>()
  for (const r of mappedPerAgent) byId.set(r.id, r)
  for (const r of recentPage.runs) byId.set(r.id, r)

  return [...byId.values()].sort((a, b) =>
    b.started_at.localeCompare(a.started_at),
  )
}

export type AgentRunsPage = {
  runs: AgentRunRow[]
  total: number
  page: number
  pageSize: number
}

const AGENT_FILTERS = new Set<AgentId>([
  'news',
  'reddit',
  'youtube',
  'x',
  'grok',
  'chain',
  'score',
  'match',
])

export async function listAgentRunsPage(opts?: {
  page?: number
  pageSize?: number
  agent?: string | null
  when?: string | null
  /** `Date#getTimezoneOffset()` so When search matches the clock in the log. */
  tzOffsetMinutes?: number | null
}): Promise<AgentRunsPage> {
  const page = Math.max(1, Math.floor(opts?.page ?? 1))
  const pageSize = Math.min(50, Math.max(1, Math.floor(opts?.pageSize ?? 20)))
  const offset = (page - 1) * pageSize
  const agent =
    opts?.agent && AGENT_FILTERS.has(opts.agent as AgentId)
      ? (opts.agent as AgentId)
      : ''
  const when = (opts?.when ?? '').trim().slice(0, 80)
  const tzOffset = clampTz(opts?.tzOffsetMinutes)
  const tzModifier = `${-tzOffset >= 0 ? '+' : ''}${-tzOffset} minutes`
  const whenLike = `%${escapeLike(when.toLowerCase())}%`

  const db = await getDb()
  if (!db) {
    const all = memoryListAgentRuns(500).filter((row) => {
      if (agent && row.agent !== agent) return false
      if (when && !memoryWhenMatch(row.started_at, when, tzOffset)) return false
      return true
    })
    return {
      runs: all.slice(offset, offset + pageSize),
      total: all.length,
      page,
      pageSize,
    }
  }

  const where = `WHERE (? = '' OR agent = ?)
     AND (
       ? = ''
       OR lower(started_at) LIKE ? ESCAPE '\\'
       OR lower(
         strftime('%Y-%m-%d %H:%M', started_at, ?) || ' ' ||
         replace(strftime('%b %d %Y %I:%M %p', started_at, ?), ' 0', ' ') || ' ' ||
         ltrim(strftime('%d', started_at, ?), '0') || ' ' || strftime('%b', started_at, ?) || ' ' ||
         strftime('%H:%M', started_at, ?)
       ) LIKE ? ESCAPE '\\'
     )`
  const whereArgs = [
    agent,
    agent,
    when,
    whenLike,
    tzModifier,
    tzModifier,
    tzModifier,
    tzModifier,
    tzModifier,
    whenLike,
  ]

  const countRow = await dbFirst<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM agent_runs ${where}`,
    whereArgs,
  )
  const total = Number(countRow?.c) || 0

  const rows = await dbAll<{
    id: string
    agent: string
    trigger: string
    started_at: string
    finished_at: string | null
    ok: number
    fetched: number
    saved: number
    narratives: number
    duration_ms: number
    error: string | null
    detail_json: string
    triggered_by: string | null
  }>(
    db,
    `SELECT * FROM agent_runs ${where} ORDER BY started_at DESC LIMIT ? OFFSET ?`,
    [...whereArgs, pageSize, offset],
  )

  return {
    runs: rows.map((r) => ({
      id: r.id,
      agent: r.agent as AgentId,
      trigger: r.trigger as AgentTrigger,
      started_at: r.started_at,
      finished_at: r.finished_at,
      ok: Boolean(r.ok),
      fetched: Number(r.fetched) || 0,
      saved: Number(r.saved) || 0,
      narratives: Number(r.narratives) || 0,
      duration_ms: Number(r.duration_ms) || 0,
      error: r.error,
      detail: parseDetail(r.detail_json),
      triggered_by: r.triggered_by,
    })),
    total,
    page,
    pageSize,
  }
}

/** Last time the X agent actually hit the Twitter API (excludes cooldown skips). */
export async function lastXApiAttemptAt(): Promise<number | null> {
  const db = await getDb()
  if (!db) {
    const runs = memoryListAgentRuns(40)
    const hit = runs.find(
      (r) =>
        r.agent === 'x' && !String(r.error ?? '').startsWith('X cooldown'),
    )
    return hit ? new Date(hit.started_at).getTime() : null
  }

  const row = await dbFirst<{ started_at: string }>(
    db,
    `SELECT started_at FROM agent_runs
     WHERE agent = 'x'
       AND (error IS NULL OR error NOT LIKE 'X cooldown%')
     ORDER BY started_at DESC
     LIMIT 1`,
  )
  return row ? new Date(row.started_at).getTime() : null
}

export async function listActiveGrokStrategies(): Promise<GrokStrategy[]> {
  const db = await getDb()
  if (!db) return memoryListActiveGrokStrategies()

  const rows = await dbAll<{
    id: string
    name: string
    query: string
    theme: string | null
    exclusions_json: string
    active: number
    created_at: string
  }>(
    db,
    `SELECT * FROM grok_strategies WHERE active = 1 ORDER BY created_at DESC LIMIT 24`,
  )

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    query: r.query,
    theme: r.theme,
    exclusions: parseStringArray(r.exclusions_json),
    active: Boolean(r.active),
    created_at: r.created_at,
  }))
}

export async function replaceGrokStrategies(
  strategies: Array<{
    name: string
    query: string
    theme?: string | null
    exclusions?: string[]
  }>,
): Promise<number> {
  const db = await getDb()
  if (!db) return memoryReplaceGrokStrategies(strategies)

  await dbRun(db, `UPDATE grok_strategies SET active = 0 WHERE active = 1`)
  const created_at = nowIso()
  let n = 0
  for (const s of strategies.slice(0, 24)) {
    const query = s.query.trim()
    if (!query) continue
    await dbRun(
      db,
      `INSERT INTO grok_strategies
        (id, name, query, theme, exclusions_json, active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
      [
        newId(),
        (s.name || 'strategy').slice(0, 80),
        query.slice(0, 400),
        s.theme?.slice(0, 120) ?? null,
        toJson(s.exclusions ?? []),
        created_at,
      ],
    )
    n += 1
  }
  return n
}

function clampTz(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(-14 * 60, Math.min(14 * 60, Math.trunc(value)))
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

function memoryWhenMatch(iso: string, query: string, tzOffsetMinutes: number): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  if (iso.toLowerCase().includes(needle)) return true
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return false
  const local = new Date(d.getTime() - tzOffsetMinutes * 60_000)
  const month = MONTHS[local.getUTCMonth()] ?? ''
  const day = String(local.getUTCDate())
  const dayPadded = day.padStart(2, '0')
  const hours = local.getUTCHours()
  const minutes = String(local.getUTCMinutes()).padStart(2, '0')
  const hh = String(hours).padStart(2, '0')
  const h12 = hours % 12 || 12
  const ampm = hours >= 12 ? 'PM' : 'AM'
  const haystack = [
    `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}-${dayPadded} ${hh}:${minutes}`,
    `${month} ${day} ${local.getUTCFullYear()} ${h12}:${minutes} ${ampm}`,
    `${day} ${month}`,
    `${month} ${dayPadded}`,
    `${hh}:${minutes}`,
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(needle)
}

function parseDetail(
  raw: string,
): Record<string, string | number | boolean | null> {
  try {
    const v = JSON.parse(raw || '{}') as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: Record<string, string | number | boolean | null> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (
        typeof val === 'string' ||
        typeof val === 'number' ||
        typeof val === 'boolean' ||
        val === null
      ) {
        out[k] = val
      } else if (Array.isArray(val)) {
        out[k] = val.map(String).join(', ')
      } else {
        out[k] = JSON.stringify(val)
      }
    }
    return out
  } catch {
    return {}
  }
}

function parseStringArray(raw: string): string[] {
  try {
    const v = JSON.parse(raw || '[]') as unknown
    return Array.isArray(v) ? v.map(String) : []
  } catch {
    return []
  }
}
