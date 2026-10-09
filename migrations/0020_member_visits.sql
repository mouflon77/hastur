-- One row per member per UTC day they opened hastur with the return cookie on.

CREATE TABLE IF NOT EXISTS member_visits (
  email TEXT NOT NULL COLLATE NOCASE,
  day TEXT NOT NULL,
  PRIMARY KEY (email, day)
);

CREATE INDEX IF NOT EXISTS member_visits_email ON member_visits (email);
