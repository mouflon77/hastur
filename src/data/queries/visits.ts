import { dbAll, dbRun, getDb } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import { memoryRecordMemberVisits } from '#/data/memory'
import { ONBOARDING_QUESTIONS } from '#/lib/onboarding'

const DAY = /^\d{4}-\d{2}-\d{2}$/

export type AudienceSnapshot = {
  users: number
  onboarded: number
  /** Users who opened during the week. Equals users during the opening week. */
  returned: number
  /** Starts at 100 and falls as people miss the week. */
  retentionPct: number
  /** True for the first 7 days after this measure was added. */
  openingWeek: boolean
  weekStarted: string | null
}

const WEEK_MS = 7 * 24 * 3_600_000

function dayOf(value: string | null | undefined): string | null {
  if (!value) return null
  const day = value.slice(0, 10)
  return DAY.test(day) ? day : null
}

function weekStartDay(now = new Date()): string {
  return new Date(now.getTime() - 6 * 24 * 3_600_000).toISOString().slice(0, 10)
}

function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10)
}

function validVisitDays(days: string[]): string[] {
  const today = utcDay()
  const earliest = new Date()
  earliest.setUTCDate(earliest.getUTCDate() - 400)
  const floor = utcDay(earliest)
  return [...new Set(days.filter((day) => DAY.test(day) && day >= floor && day <= today))].slice(
    0,
    60,
  )
}

export async function recordMemberVisits(email: string, days: string[]): Promise<void> {
  const normalized = normalizeEmail(email)
  const clean = validVisitDays(days)
  if (!clean.length) return
  const db = await getDb()
  if (!db) {
    memoryRecordMemberVisits(normalized, clean)
    return
  }
  for (const day of clean) {
    await dbRun(
      db,
      `INSERT OR IGNORE INTO member_visits (email, day) VALUES (?, ?)`,
      [normalized, day],
    )
  }
}

async function accountEmails(): Promise<Set<string>> {
  const emails = new Set<string>()
  const db = await getDb()
  if (!db) {
    const { memoryListAdmins, memoryListMembers } = await import('#/data/memory')
    for (const row of memoryListMembers()) emails.add(normalizeEmail(row.email))
    for (const row of memoryListAdmins()) emails.add(normalizeEmail(row.email))
  } else {
    const rows = await dbAll<{ email: string }>(
      db,
      `SELECT email FROM members
       UNION
       SELECT email FROM admins`,
    )
    for (const row of rows) emails.add(normalizeEmail(row.email))
  }
  try {
    const { getServerEnv } = await import('#/server/env.server')
    const envSuper = await getServerEnv('SUPER_ADMIN_EMAIL')
    if (envSuper) emails.add(normalizeEmail(envSuper))
  } catch {
    const envSuper = process.env.SUPER_ADMIN_EMAIL?.trim()
    if (envSuper) emails.add(normalizeEmail(envSuper))
  }
  emails.delete('')
  return emails
}

export async function audienceSnapshot(): Promise<AudienceSnapshot> {
  const questionCount = ONBOARDING_QUESTIONS.length
  const accounts = await accountEmails()
  const db = await getDb()
  const finished = new Set<string>()
  const openedOn = new Map<string, string>()
  const visitDays = new Map<string, string[]>()
  let weekStarted: string | null = null

  if (!db) {
    const {
      memoryAccountOpenedDays,
      memoryListOnboardingEmails,
      memoryMemberVisitDayList,
      memoryReturnWeekSince,
    } = await import('#/data/memory')
    weekStarted = memoryReturnWeekSince()
    for (const email of memoryListOnboardingEmails(questionCount)) {
      finished.add(normalizeEmail(email))
    }
    for (const [email, day] of memoryAccountOpenedDays()) {
      const opened = dayOf(day)
      if (opened) openedOn.set(normalizeEmail(email), opened)
    }
    for (const [email, days] of memoryMemberVisitDayList()) {
      visitDays.set(normalizeEmail(email), days)
    }
  } else {
    const onboardedRows = await dbAll<{ email: string }>(
      db,
      `SELECT email FROM onboarding_answers
       GROUP BY email
       HAVING COUNT(DISTINCT question_id) >= ?`,
      [questionCount],
    )
    for (const row of onboardedRows) finished.add(normalizeEmail(row.email))
    const openedRows = await dbAll<{ email: string; created_at: string }>(
      db,
      `SELECT email, created_at FROM members
       UNION ALL
       SELECT email, created_at FROM admins`,
    )
    for (const row of openedRows) {
      const opened = dayOf(row.created_at)
      if (!opened) continue
      const email = normalizeEmail(row.email)
      const prev = openedOn.get(email)
      if (!prev || opened < prev) openedOn.set(email, opened)
    }
    const visitRows = await dbAll<{ email: string; day: string }>(
      db,
      `SELECT email, day FROM member_visits`,
    )
    for (const row of visitRows) {
      const email = normalizeEmail(row.email)
      const list = visitDays.get(email) ?? []
      list.push(String(row.day))
      visitDays.set(email, list)
    }
    try {
      const mark = await dbAll<{ marked_at: string }>(
        db,
        `SELECT marked_at FROM analytics_marks WHERE key = 'return_week'`,
      )
      weekStarted = mark[0]?.marked_at ?? null
    } catch (error) {
      console.error('[audience] return week mark unavailable', error)
    }
  }

  const now = Date.now()
  const startedAt = weekStarted ? Date.parse(weekStarted) : Number.NaN
  const openingWeek =
    !Number.isFinite(startedAt) || now < startedAt + WEEK_MS
  const floor = weekStartDay()
  let onboarded = 0
  let returned = 0
  for (const email of accounts) {
    if (finished.has(email)) onboarded += 1
    if (openingWeek) {
      returned += 1
      continue
    }
    const joined = openedOn.get(email)
    const days = visitDays.get(email) ?? []
    const openedThisWeek =
      (joined != null && joined >= floor) || days.some((day) => day >= floor)
    if (openedThisWeek) returned += 1
  }
  const users = accounts.size
  return {
    users,
    onboarded,
    returned,
    retentionPct: users === 0 ? 100 : Math.round((returned / users) * 100),
    openingWeek,
    weekStarted,
  }
}
