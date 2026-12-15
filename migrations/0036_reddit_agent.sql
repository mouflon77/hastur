-- Allow reddit as a standalone runnable agent in agent_runs.

CREATE TABLE agent_runs_new (
  id TEXT PRIMARY KEY NOT NULL,
  agent TEXT NOT NULL CHECK (agent IN ('news', 'reddit', 'youtube', 'x', 'grok', 'chain', 'score', 'match')),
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

INSERT INTO agent_runs_new
  (id, agent, trigger, started_at, finished_at, ok, fetched, saved, narratives,
   duration_ms, error, detail_json, triggered_by)
SELECT id, agent, trigger, started_at, finished_at, ok, fetched, saved, narratives,
       duration_ms, error, detail_json, triggered_by
FROM agent_runs;

DROP TABLE agent_runs;
ALTER TABLE agent_runs_new RENAME TO agent_runs;

CREATE INDEX IF NOT EXISTS agent_runs_started_at_desc
  ON agent_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS agent_runs_agent_started
  ON agent_runs (agent, started_at DESC);
