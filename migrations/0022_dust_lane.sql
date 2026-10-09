-- Lane and duration are recorded when a token turns to dust.
-- Rows before this mark are not used for the median.

CREATE TABLE IF NOT EXISTS analytics_marks (
  key TEXT PRIMARY KEY,
  marked_at TEXT NOT NULL
);

INSERT INTO analytics_marks (key, marked_at)
SELECT 'dust_lane', strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE NOT EXISTS (SELECT 1 FROM analytics_marks WHERE key = 'dust_lane');

CREATE TABLE IF NOT EXISTS launch_dust_lanes (
  launch_id TEXT PRIMARY KEY,
  dusted_at TEXT NOT NULL,
  launched_at TEXT NOT NULL,
  lane TEXT NOT NULL CHECK (lane IN ('early', 'forming', 'outbreak'))
);

CREATE INDEX IF NOT EXISTS idx_launch_dust_lanes_dusted
  ON launch_dust_lanes (dusted_at);
