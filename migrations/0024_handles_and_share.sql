-- Admin handles, and a public alphanumeric address for each narrative.

ALTER TABLE admins ADD COLUMN name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS admins_name_nocase
  ON admins (name COLLATE NOCASE);

ALTER TABLE narratives ADD COLUMN share_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS narratives_share_code
  ON narratives (share_code);
