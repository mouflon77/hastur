-- SQLite cannot change a CHECK in place. Rebuild admins so advisor is allowed.

CREATE TABLE admins_role_rebuild (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('super', 'admin', 'advisor')),
  permissions TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT,
  password_hash TEXT
);

INSERT INTO admins_role_rebuild (
  id, email, role, permissions, created_at, updated_at, created_by, password_hash
)
SELECT id, email, role, permissions, created_at, updated_at, created_by, password_hash
FROM admins;

DROP TABLE admins;
ALTER TABLE admins_role_rebuild RENAME TO admins;

CREATE INDEX IF NOT EXISTS admins_email_lower ON admins (email);
