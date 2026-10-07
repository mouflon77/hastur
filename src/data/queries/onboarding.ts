import { dbAll, dbRun, getDb, nowIso } from '#/data/db'
import {
  memoryListOnboarding,
  memoryOnboardingCounts,
  memoryUpsertOnboarding,
} from '#/data/memory'
import type { OnboardingAnswers, OnboardingQuestionId } from '#/lib/onboarding'
import { normalizeEmail } from '#/data/adminTypes'

export async function answersForEmail(email: string): Promise<OnboardingAnswers> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  const rows = db
    ? await dbAll<{ question_id: string; option_id: string }>(
        db,
        `SELECT question_id, option_id FROM onboarding_answers WHERE email = ? COLLATE NOCASE`,
        [normalized],
      )
    : memoryListOnboarding(normalized)
  const answers: OnboardingAnswers = {}
  for (const row of rows) {
    answers[row.question_id as OnboardingQuestionId] = row.option_id
  }
  return answers
}

export async function upsertOnboardingAnswer(
  email: string,
  questionId: string,
  optionId: string,
): Promise<void> {
  const normalized = normalizeEmail(email)
  const db = await getDb()
  if (!db) {
    memoryUpsertOnboarding(normalized, questionId, optionId)
    return
  }
  await dbRun(
    db,
    `INSERT INTO onboarding_answers (email, question_id, option_id, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(email, question_id) DO UPDATE SET
       option_id = excluded.option_id,
       updated_at = excluded.updated_at`,
    [normalized, questionId, optionId, nowIso()],
  )
}

export async function onboardingCounts(): Promise<
  Array<{ question_id: string; option_id: string; count: number }>
> {
  const db = await getDb()
  if (!db) return memoryOnboardingCounts()
  return dbAll<{ question_id: string; option_id: string; count: number }>(
    db,
    `SELECT question_id, option_id, COUNT(*) AS count
     FROM onboarding_answers
     GROUP BY question_id, option_id`,
  )
}
