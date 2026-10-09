import { dbAll, dbRun, getDb } from '#/data/db'
import { normalizeEmail } from '#/data/adminTypes'
import {
  memoryMemberVisitStats,
  memoryOnboardedMemberCount,
  memoryRecordMemberVisits,
} from '#/data/memory'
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

export async function audienceSnapshot(): Promise<AudienceSnapshot> {
  const questionCount = ONBOARDING_QUESTIONS.length
  const db = await getDb()
  if (!db) {
    const { memoryListMembers } = await import('#/data/memory')
    const users = memoryListMembers().length
    const onboarded = memoryOnboardedMemberCount(questionCount)
    const { seen, returned } = memoryMemberVisitStats()
    return {
      users,
      onboarded,
      seen,
      returned,
      retentionPct: users === 0 ? 0 : Math.round((returned / users) * 100),
    }
  }
  const userRows = await dbAll<{ n: number }>(db, `SELECT COUNT(*) AS n FROM members`)
  const onboardedRows = await dbAll<{ n: number }>(
    db,
    `SELECT COUNT(*) AS n FROM (
       SELECT email FROM onboarding_answers
       GROUP BY email
       HAVING COUNT(DISTINCT question_id) >= ?
     )`,
    [questionCount],
  )
  const visitRows = await dbAll<{ seen: number; returned: number }>(
    db,
    `SELECT
       SUM(CASE WHEN days >= 1 THEN 1 ELSE 0 END) AS seen,
       SUM(CASE WHEN days >= 2 THEN 1 ELSE 0 END) AS returned
     FROM (
       SELECT email, COUNT(*) AS days
       FROM member_visits
       GROUP BY email
     )`,
  )
  const users = Number(userRows[0]?.n) || 0
  const onboarded = Number(onboardedRows[0]?.n) || 0
  const seen = Number(visitRows[0]?.seen) || 0
  const returned = Number(visitRows[0]?.returned) || 0
  return {
    users,
    onboarded,
    seen,
    returned,
    retentionPct: users === 0 ? 0 : Math.round((returned / users) * 100),
  }
}
