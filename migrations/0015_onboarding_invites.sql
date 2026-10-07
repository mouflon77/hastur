-- Answers keyed by email so admins and profiles share one onboarding record.
-- Existing member answers are copied across.

CREATE TABLE IF NOT EXISTS onboarding_answers (
  email TEXT NOT NULL COLLATE NOCASE,
  question_id TEXT NOT NULL,
  option_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (email, question_id)
);

INSERT OR IGNORE INTO onboarding_answers (email, question_id, option_id, updated_at)
SELECT m.email, o.question_id, o.option_id, o.updated_at
FROM member_onboarding o
JOIN members m ON m.id = o.member_id;

-- One-time signup invites. activated_at is set when a new account uses the code.
CREATE TABLE IF NOT EXISTS invite_codes (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  activated_at TEXT,
  activated_by TEXT
);

CREATE INDEX IF NOT EXISTS invite_codes_created
  ON invite_codes (created_at DESC);
