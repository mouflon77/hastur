-- Emails waiting for an admin to approve or decline early access.
-- One row per email. pending until decided.

CREATE TABLE IF NOT EXISTS access_requests (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT
);

CREATE INDEX IF NOT EXISTS access_requests_status_created
  ON access_requests (status, created_at DESC);
