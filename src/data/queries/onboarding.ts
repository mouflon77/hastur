import { dbAll, dbRun, getDb, nowIso } from '#/data/db'
import {
  memoryListOnboarding,
  memoryOnboardingCounts,
  memoryUpsertOnboarding,
} from '#/data/memory'
import type { OnboardingAnswers, OnboardingQuestionId } from '#/lib/onboarding'

export async function answersForMember(
  memberId: string,
): Promise<OnboardingAnswers> {
  const db = await getDb()
  const rows = db
    ? await dbAll<{ question_id: string; option_id: string }>(
        db,
        `SELECT question_id, option_id FROM member_onboarding WHERE member_id = ?`,
        [memberId],
      )
    : memoryListOnboarding(memberId)
  const answers: OnboardingAnswers = {}
  for (const row of rows) {
    answers[row.question_id as OnboardingQuestionId] = row.option_id
  }
  return answers
}

export async function upsertOnboardingAnswer(
  memberId: string,
  questionId: string,
  optionId: string,
): Promise<void> {
  const db = await getDb()
  if (!db) {
    memoryUpsertOnboarding(memberId, questionId, optionId)
    return
  }
  await dbRun(
    db,
    `INSERT INTO member_onboarding (member_id, question_id, option_id, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(member_id, question_id) DO UPDATE SET
       option_id = excluded.option_id,
       updated_at = excluded.updated_at`,
    [memberId, questionId, optionId, nowIso()],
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
     FROM member_onboarding
     GROUP BY question_id, option_id`,
  )
}
