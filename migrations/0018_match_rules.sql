-- Structured match training rules (Additional Learning).
-- Core rules stay in code / Gemini systemInstruction.
CREATE TABLE IF NOT EXISTS match_rules (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('positive', 'negative', 'boost')),
  phrase TEXT NOT NULL,
  coin_symbol TEXT NOT NULL DEFAULT '',
  coin_name TEXT NOT NULL DEFAULT '',
  coin_address TEXT,
  rationale TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  phrase_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);

CREATE INDEX IF NOT EXISTS match_rules_active_kind
  ON match_rules (active, kind, updated_at DESC);

CREATE INDEX IF NOT EXISTS match_rules_phrase_hash
  ON match_rules (phrase_hash)
  WHERE phrase_hash IS NOT NULL;

-- Seed the builtins that used to live as ALIAS / BOOST lines in the prompt.
INSERT OR IGNORE INTO match_rules
  (id, kind, phrase, coin_symbol, coin_name, coin_address, rationale, active, phrase_hash, created_at, updated_at, created_by)
VALUES
  ('rule-gonta-alias', 'positive', 'gonta', 'GONTA', '', NULL,
   'Builtin: lore phrase gonta maps to $GONTA', 1, NULL, datetime('now'), datetime('now'), 'system'),
  ('rule-capybara-alias', 'positive', 'capybara', 'GONTA', '', NULL,
   'Builtin: lore phrase capybara maps to $GONTA', 1, NULL, datetime('now'), datetime('now'), 'system'),
  ('rule-hashtag-boost', 'boost', 'hashtag', '', '', NULL,
   'Builtin: boost stories that lean on a hashtag hook', 1, NULL, datetime('now'), datetime('now'), 'system');
