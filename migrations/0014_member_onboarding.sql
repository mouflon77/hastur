-- One row per profile per onboarding question. option_id matches src/lib/onboarding.ts.

CREATE TABLE IF NOT EXISTS member_onboarding (
  member_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (member_id, question_id)
);

CREATE INDEX IF NOT EXISTS member_onboarding_question
  ON member_onboarding (question_id, option_id);
