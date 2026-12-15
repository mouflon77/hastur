-- Peak fully diluted value, stamped only when FDV makes a new high.
ALTER TABLE launches ADD COLUMN ath_fdv_usd REAL;
ALTER TABLE launches ADD COLUMN ath_fdv_at TEXT;
