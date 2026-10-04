-- Named news RSS feeds the admin can monitor and extend.
-- Built-in rows match the feeds the news agent already rotates through.

CREATE TABLE IF NOT EXISTS rss_feeds (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  last_ok INTEGER,
  last_items INTEGER,
  last_error TEXT,
  last_sample TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO rss_feeds (id, name, url, enabled, builtin) VALUES
  (
    'rss-google-viral',
    'Google News · viral & culture',
    'https://news.google.com/rss/search?q=viral+OR+meme+OR+internet+culture&hl=en-US&gl=US&ceid=US:en',
    1,
    1
  ),
  (
    'rss-google-tech',
    'Google News · technology',
    'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en',
    1,
    1
  ),
  (
    'rss-bbc-tech',
    'BBC Technology',
    'https://feeds.bbci.co.uk/news/technology/rss.xml',
    1,
    1
  ),
  (
    'rss-reddit-culture',
    'Reddit · r/internetculture',
    'https://www.reddit.com/r/internetculture/.rss',
    1,
    1
  );
