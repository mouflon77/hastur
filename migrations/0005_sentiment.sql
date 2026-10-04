-- Sentiment scores on each narrative. Old attention/gap/velocity columns stay.

ALTER TABLE narratives ADD COLUMN s_conv REAL;
ALTER TABLE narratives ADD COLUMN s_fringe REAL;
ALTER TABLE narratives ADD COLUMN v_abn REAL;
ALTER TABLE narratives ADD COLUMN r0 REAL;
ALTER TABLE narratives ADD COLUMN sentiment_band TEXT;
ALTER TABLE narratives ADD COLUMN bridge INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS signal_embeddings (
  signal_id TEXT PRIMARY KEY NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  vector_json TEXT NOT NULL,
  embedded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS frame_baselines (
  frame TEXT NOT NULL,
  day TEXT NOT NULL,
  niche_hits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (frame, day)
);

CREATE TABLE IF NOT EXISTS narrative_sentiment (
  id TEXT PRIMARY KEY NOT NULL,
  narrative_id TEXT NOT NULL REFERENCES narratives(id) ON DELETE CASCADE,
  observed_at TEXT NOT NULL,
  s_conv REAL,
  s_fringe REAL,
  v_abn REAL,
  beta REAL,
  gamma REAL,
  r0 REAL,
  bridge INTEGER NOT NULL DEFAULT 0,
  band TEXT,
  sample_n INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS narrative_sentiment_narr_obs
  ON narrative_sentiment (narrative_id, observed_at DESC);
