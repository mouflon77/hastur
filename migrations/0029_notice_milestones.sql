ALTER TABLE narrative_notice_state ADD COLUMN r0 REAL;
ALTER TABLE narrative_notice_state ADD COLUMN x_alerted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE signals ADD COLUMN impression_count INTEGER;
