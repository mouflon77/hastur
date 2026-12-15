-- Desk trade ledger for Account PnL (forward-looking from first record).
CREATE TABLE IF NOT EXISTS desk_trades (
  id TEXT PRIMARY KEY,
  member_email TEXT NOT NULL,
  wallet TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  mint TEXT NOT NULL,
  symbol TEXT NOT NULL,
  qty_atomic TEXT NOT NULL,
  qty_ui REAL NOT NULL,
  sol_atomic TEXT NOT NULL,
  price_usd REAL,
  fee_bps INTEGER NOT NULL DEFAULT 40,
  signature TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS desk_trades_wallet_mint
  ON desk_trades (wallet, mint, created_at);

CREATE INDEX IF NOT EXISTS desk_trades_member
  ON desk_trades (member_email, created_at);

-- App-level overrides (e.g. swap_platform_fee_bps).
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);
