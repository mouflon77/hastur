-- Members must accept the current terms version. Logins are timed from Monday 00:01 UTC.

ALTER TABLE members ADD COLUMN terms_version TEXT;

CREATE TABLE IF NOT EXISTS member_logins (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  logged_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS member_logins_email_at
  ON member_logins (email, logged_at);
