ALTER TABLE notification_prefs ADD COLUMN near INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notification_prefs ADD COLUMN forming INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notification_prefs ADD COLUMN outbreak INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notification_prefs ADD COLUMN reach INTEGER NOT NULL DEFAULT 1;
UPDATE notification_prefs
SET near = watches,
    forming = watches,
    outbreak = watches,
    reach = watches;
