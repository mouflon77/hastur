-- The same headline was inserted again when its slug drifted.
-- Keep the oldest card for each title and move the copies onto it.

DROP TABLE IF EXISTS _narrative_merge;

CREATE TABLE _narrative_merge (
  drop_id TEXT PRIMARY KEY NOT NULL,
  keep_id TEXT NOT NULL
);

INSERT INTO _narrative_merge (drop_id, keep_id)
SELECT dupe.id, keeper.id
FROM narratives dupe
JOIN narratives keeper ON keeper.title = dupe.title
WHERE keeper.id = (
  SELECT n2.id
  FROM narratives n2
  WHERE n2.title = dupe.title
  ORDER BY n2.created_at ASC, n2.id ASC
  LIMIT 1
)
AND dupe.id != keeper.id;

INSERT OR IGNORE INTO narrative_signals (narrative_id, signal_id)
SELECT m.keep_id, ns.signal_id
FROM narrative_signals ns
JOIN _narrative_merge m ON m.drop_id = ns.narrative_id;

INSERT OR IGNORE INTO narrative_launches (narrative_id, launch_id, pinned)
SELECT m.keep_id, nl.launch_id, nl.pinned
FROM narrative_launches nl
JOIN _narrative_merge m ON m.drop_id = nl.narrative_id;

UPDATE narrative_launches
SET pinned = 1
WHERE pinned = 0
  AND EXISTS (
    SELECT 1
    FROM narrative_launches src
    JOIN _narrative_merge m ON m.drop_id = src.narrative_id
    WHERE src.pinned = 1
      AND src.launch_id = narrative_launches.launch_id
      AND m.keep_id = narrative_launches.narrative_id
  );

UPDATE narrative_sentiment
SET narrative_id = (
  SELECT keep_id FROM _narrative_merge WHERE drop_id = narrative_sentiment.narrative_id
)
WHERE narrative_id IN (SELECT drop_id FROM _narrative_merge);

DELETE FROM narratives WHERE id IN (SELECT drop_id FROM _narrative_merge);

DROP TABLE _narrative_merge;
