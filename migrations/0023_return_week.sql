-- Weekly return measure. The first seven days count every user.

CREATE TABLE IF NOT EXISTS analytics_marks (
  key TEXT PRIMARY KEY,
  marked_at TEXT NOT NULL
);

INSERT INTO analytics_marks (key, marked_at)
SELECT 'return_week', strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE NOT EXISTS (SELECT 1 FROM analytics_marks WHERE key = 'return_week');
