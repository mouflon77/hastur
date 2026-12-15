-- Per-user watch baseline lane for stage-move capsules on Pulse.
ALTER TABLE notification_watches ADD COLUMN lane_at_watch TEXT;
