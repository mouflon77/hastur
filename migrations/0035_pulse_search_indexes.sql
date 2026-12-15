-- Indexes for Pulse narrative and coin search across active and historical rows.

CREATE INDEX IF NOT EXISTS narrative_launches_launch_id
  ON narrative_launches (launch_id);

CREATE INDEX IF NOT EXISTS launches_symbol_nocase
  ON launches (symbol COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS launches_name_nocase
  ON launches (name COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS launches_address_nocase
  ON launches (address COLLATE NOCASE);

CREATE INDEX IF NOT EXISTS narratives_title_nocase
  ON narratives (title COLLATE NOCASE);
