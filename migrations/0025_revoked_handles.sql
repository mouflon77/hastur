-- A revoked handle cannot be chosen again. The member is sent back to pick a new one.
-- The handle_revoked column is added by the running worker when it is missing.

CREATE TABLE IF NOT EXISTS revoked_handles (
  handle TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  email TEXT NOT NULL,
  revoked_at TEXT NOT NULL,
  revoked_by TEXT NOT NULL
);
