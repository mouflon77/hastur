-- Personal passwords for allowlisted emails. Null until that person chooses one.
ALTER TABLE admins ADD COLUMN password_hash TEXT;

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS password_resets_email ON password_resets (email);
