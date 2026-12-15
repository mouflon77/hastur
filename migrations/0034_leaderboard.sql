-- Peak reproduction number (R0) and precomputed leaderboard snapshots.
ALTER TABLE narratives ADD COLUMN r0_peak REAL;
ALTER TABLE narratives ADD COLUMN r0_peak_at TEXT;

UPDATE narratives
SET
  r0_peak = COALESCE(
    (SELECT MAX(ns.r0) FROM narrative_sentiment ns WHERE ns.narrative_id = narratives.id),
    r0
  ),
  r0_peak_at = COALESCE(
    (
      SELECT ns.observed_at
      FROM narrative_sentiment ns
      WHERE ns.narrative_id = narratives.id AND ns.r0 IS NOT NULL
      ORDER BY ns.r0 DESC, ns.observed_at DESC
      LIMIT 1
    ),
    updated_at
  )
WHERE r0_peak IS NULL AND r0 IS NOT NULL;

CREATE INDEX IF NOT EXISTS narratives_r0_peak_desc
  ON narratives (r0_peak DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS launches_ath_fdv_desc
  ON launches (ath_fdv_usd DESC, ath_fdv_at DESC);

CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
  metric TEXT NOT NULL CHECK (metric IN ('ath', 'r0')),
  window TEXT NOT NULL CHECK (window IN ('6h', '12h', '1d', '1w', '1m')),
  payload_json TEXT NOT NULL,
  computed_at TEXT NOT NULL,
  PRIMARY KEY (metric, window)
);
