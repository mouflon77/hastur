-- What the token says it is: launch description plus social post or bio.
-- Null means we have not looked. Empty string means we looked and found none.

ALTER TABLE launches ADD COLUMN description TEXT;
ALTER TABLE launches ADD COLUMN socials TEXT;
