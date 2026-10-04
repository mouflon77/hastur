-- Cached Gemini vectors for coin stories and post summaries.
-- Keyed by a hash of the text so the raw story is not stored twice.

CREATE TABLE IF NOT EXISTS text_embeddings (
  text_hash TEXT NOT NULL,
  model TEXT NOT NULL,
  vector_json TEXT NOT NULL,
  embedded_at TEXT NOT NULL,
  PRIMARY KEY (text_hash, model)
);
