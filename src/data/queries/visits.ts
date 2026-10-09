import { dbAll, dbRun, getDb } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import { memoryRecordMemberVisits } from '#/data/memory'
import { ONBOARDING_QUESTIONS } from '#/lib/onboarding'

const DAY = /^\d{4}-\d{2}-\d{2}$/

export type AudienceSnapshot = {
  users: number
  onboarded: number
  seen: number
  returned: number
  retentionPct: number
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
  const visitDays = new Map<string, number>()

  if (!db) {
    const { memoryListOnboardingEmails, memoryMemberVisitDays } = await import(
      '#/data/memory'
    )
    for (const email of memoryListOnboardingEmails(questionCount)) {
      finished.add(normalizeEmail(email))
    }
    for (const [email, days] of memoryMemberVisitDays()) {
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
    const visitRows = await dbAll<{ email: string; days: number }>(
      db,
      `SELECT email, COUNT(*) AS days FROM member_visits GROUP BY email`,
    )
    for (const row of visitRows) {
      visitDays.set(normalizeEmail(row.email), Number(row.days) || 0)
    }
  }

  let onboarded = 0
  let seen = 0
  let returned = 0
  for (const email of accounts) {
    if (finished.has(email)) onboarded += 1
    const days = visitDays.get(email) ?? 0
    if (days >= 1) seen += 1
    if (days >= 2) returned += 1
  }
  const users = accounts.size
  return {
    users,
    onboarded,
    seen,
    returned,
    retentionPct: users === 0 ? 0 : Math.round((returned / users) * 100),
  }
}
