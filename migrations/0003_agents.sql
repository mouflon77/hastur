-- Allow youtube signals + agent activity log + Grok discovery strategies.
-- SQLite cannot ALTER CHECK; recreate signals table.

CREATE TABLE signals_new (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('x', 'tiktok', 'news', 'sports', 'youtube')),
  source_id TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  entities TEXT NOT NULL DEFAULT '[]',
  engagement INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source, source_id)
);

INSERT INTO signals_new
  (id, source, source_id, body, url, entities, engagement, occurred_at, created_at)
SELECT id, source, source_id, body, url, entities, engagement, occurred_at, created_at
FROM signals;

DROP TABLE signals;
ALTER TABLE signals_new RENAME TO signals;

CREATE INDEX IF NOT EXISTS signals_source_occurred
  ON signals (source, occurred_at DESC);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY NOT NULL,
  agent TEXT NOT NULL CHECK (agent IN ('news', 'youtube', 'x', 'grok', 'chain')),
  trigger TEXT NOT NULL CHECK (trigger IN ('cron', 'manual', 'pulse_refresh')),
  started_at TEXT NOT NULL,
  finished_at TEXT,
  ok INTEGER NOT NULL DEFAULT 1,
  fetched INTEGER NOT NULL DEFAULT 0,
  saved INTEGER NOT NULL DEFAULT 0,
  narratives INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  triggered_by TEXT
);

CREATE INDEX IF NOT EXISTS agent_runs_started_at_desc
  ON agent_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS agent_runs_agent_started
  ON agent_runs (agent, started_at DESC);

CREATE TABLE IF NOT EXISTS grok_strategies (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  query TEXT NOT NULL,
  theme TEXT,
  exclusions_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS grok_strategies_active_created
  ON grok_strategies (active, created_at DESC);
