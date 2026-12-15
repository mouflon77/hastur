-- Purge legacy unpinned auto-matches (e.g. undescribed shells and multi-narrative duplicates)
-- and reset leaderboard snapshots so only strict X-story + Gemini parity links remain.

DELETE FROM narrative_launches WHERE pinned = 0;
DELETE FROM leaderboard_snapshots;
