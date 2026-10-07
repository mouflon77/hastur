-- Publisher feeds that answer from a datacenter. Google News often 503s there.
-- Built-in so they show in Settings. Turn one off instead of deleting it.

INSERT OR IGNORE INTO rss_feeds (id, name, url, enabled, builtin) VALUES
  (
    'rss-bbc-front',
    'BBC News',
    'https://feeds.bbci.co.uk/news/rss.xml',
    1,
    1
  ),
  (
    'rss-bbc-entertainment',
    'BBC Entertainment & Arts',
    'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml',
    1,
    1
  ),
  (
    'rss-guardian-tech',
    'The Guardian · technology',
    'https://www.theguardian.com/technology/rss',
    1,
    1
  ),
  (
    'rss-verge',
    'The Verge',
    'https://www.theverge.com/rss/index.xml',
    1,
    1
  ),
  (
    'rss-npr-tech',
    'NPR · technology',
    'https://feeds.npr.org/1019/rss.xml',
    1,
    1
  ),
  (
    'rss-ars',
    'Ars Technica',
    'https://feeds.arstechnica.com/arstechnica/index',
    1,
    1
  );
