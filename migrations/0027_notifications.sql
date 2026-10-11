-- In-app notices and browser push subscriptions.
-- Watches are copied from the hastur_watch cookie so the score cron can see them.

CREATE TABLE IF NOT EXISTS notification_watches (
  email TEXT NOT NULL COLLATE NOCASE,
  narrative_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (email, narrative_id)
);

CREATE INDEX IF NOT EXISTS notification_watches_narrative
  ON notification_watches (narrative_id);

CREATE TABLE IF NOT EXISTS narrative_notice_state (
  narrative_id TEXT PRIMARY KEY NOT NULL,
  trend TEXT NOT NULL,
  band TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notification_prefs (
  email TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
  watches INTEGER NOT NULL DEFAULT 1,
  launches INTEGER NOT NULL DEFAULT 1,
  messages INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS push_subscriptions_email
  ON push_subscriptions (email);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  href TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);

CREATE INDEX IF NOT EXISTS notifications_email_created
  ON notifications (email, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_broadcasts (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS launch_notices (
  launch_id TEXT PRIMARY KEY NOT NULL,
  noticed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
