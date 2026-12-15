-- CoinGecko platforms.solana mint cache for Desk top-30 (verified contracts only).
CREATE TABLE IF NOT EXISTS coingecko_solana_mints (
  coingecko_id TEXT PRIMARY KEY,
  mint TEXT NOT NULL,
  symbol TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS coingecko_solana_mints_mint
  ON coingecko_solana_mints (mint COLLATE NOCASE);
