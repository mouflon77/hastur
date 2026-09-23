-- Admin allowlist (email-gated Settings). Bootstrap super comes from SUPER_ADMIN_EMAIL env.

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('super', 'admin')),
  permissions TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_by TEXT
);

CREATE INDEX IF NOT EXISTS admins_email_lower ON admins (email);
