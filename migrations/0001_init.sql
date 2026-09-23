-- Hastur D1 schema (SQLite). Applied via: npx wrangler d1 migrations apply hastur-db --local|--remote

CREATE TABLE IF NOT EXISTS signals (
  id TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('x', 'tiktok', 'news', 'sports')),
  source_id TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  entities TEXT NOT NULL DEFAULT '[]',
  engagement INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source, source_id)
);

CREATE TABLE IF NOT EXISTS narratives (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  thesis TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('social', 'news', 'sports')),
  stage TEXT NOT NULL DEFAULT 'early'
    CHECK (stage IN ('early', 'forming', 'accelerating')),
  attention INTEGER NOT NULL DEFAULT 0 CHECK (attention BETWEEN 0 AND 100),
  gap INTEGER NOT NULL DEFAULT 0 CHECK (gap BETWEEN 0 AND 100),
  velocity INTEGER NOT NULL DEFAULT 0,
  lore_score INTEGER NOT NULL DEFAULT 0 CHECK (lore_score BETWEEN 0 AND 100),
  lore_type TEXT,
  coin_hook TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS launches (
  id TEXT PRIMARY KEY NOT NULL,
  venue TEXT NOT NULL CHECK (venue IN ('pumpfun', 'pons')),
  chain TEXT NOT NULL,
  address TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  uri TEXT,
  lifecycle_stage TEXT NOT NULL DEFAULT 'launched'
    CHECK (lifecycle_stage IN ('launched', 'graduated', 'ath', 'dust')),
  launched_at TEXT NOT NULL,
  graduated_at TEXT,
  ath_usd REAL,
  ath_at TEXT,
  dust_at TEXT,
  first_price_usd REAL,
  final_price_usd REAL,
  final_mcap_usd REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (venue, address)
);

CREATE TABLE IF NOT EXISTS launch_ticks (
  id TEXT PRIMARY KEY NOT NULL,
  launch_id TEXT NOT NULL REFERENCES launches(id) ON DELETE CASCADE,
  price_usd REAL NOT NULL,
  mcap_usd REAL,
  observed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lifecycle_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ath_multiple REAL NOT NULL DEFAULT 2,
  dust_drawdown_pct REAL NOT NULL DEFAULT 90,
  dust_idle_hours INTEGER NOT NULL DEFAULT 24,
  dust_max_mcap_usd REAL NOT NULL DEFAULT 1000,
  tick_interval_minutes INTEGER NOT NULL DEFAULT 15,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO lifecycle_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS narrative_signals (
  narrative_id TEXT NOT NULL REFERENCES narratives(id) ON DELETE CASCADE,
  signal_id TEXT NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
  PRIMARY KEY (narrative_id, signal_id)
);

CREATE TABLE IF NOT EXISTS narrative_launches (
  narrative_id TEXT NOT NULL REFERENCES narratives(id) ON DELETE CASCADE,
  launch_id TEXT NOT NULL REFERENCES launches(id) ON DELETE CASCADE,
  pinned INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (narrative_id, launch_id)
);

CREATE TABLE IF NOT EXISTS signal_engagement_ticks (
  id TEXT PRIMARY KEY NOT NULL,
  signal_id TEXT NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
  engagement REAL NOT NULL DEFAULT 0,
  observed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS match_brain (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  prompt TEXT NOT NULL,
  min_score INTEGER NOT NULL DEFAULT 18,
  use_gemini INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS match_examples (
  id TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('good', 'bad')),
  lore_text TEXT NOT NULL,
  coin_symbol TEXT NOT NULL,
  coin_name TEXT NOT NULL DEFAULT '',
  coin_address TEXT,
  understanding TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS signals_occurred_at_desc ON signals (occurred_at DESC);
CREATE INDEX IF NOT EXISTS narratives_attention_desc ON narratives (attention DESC);
CREATE INDEX IF NOT EXISTS narratives_gap_desc ON narratives (gap DESC);
CREATE INDEX IF NOT EXISTS narratives_lore_score_desc ON narratives (lore_score DESC);
CREATE INDEX IF NOT EXISTS narratives_updated_at_desc ON narratives (updated_at DESC);
CREATE INDEX IF NOT EXISTS launches_lifecycle_stage ON launches (lifecycle_stage);
CREATE INDEX IF NOT EXISTS launches_symbol_lower ON launches (symbol);
CREATE INDEX IF NOT EXISTS launches_launched_at_desc ON launches (launched_at DESC);
CREATE INDEX IF NOT EXISTS launch_ticks_launch_observed ON launch_ticks (launch_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS signal_engagement_ticks_signal_observed
  ON signal_engagement_ticks (signal_id, observed_at);
CREATE INDEX IF NOT EXISTS match_examples_created_at_desc ON match_examples (created_at DESC);
