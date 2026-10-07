-- Public profile name. Unique, no spaces, under 20 characters (enforced in app).
-- Multiple NULLs are allowed so existing members can sign in and choose a name.

ALTER TABLE members ADD COLUMN name TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS members_name_nocase
  ON members (name COLLATE NOCASE);
