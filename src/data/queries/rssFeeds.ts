import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
import {
  memoryAddRssFeed,
  memoryDeleteRssFeed,
  memoryListRssFeeds,
  memoryNextRssFeed,
  memoryRecordRssProbe,
  memorySetRssFeedEnabled,
} from '#/data/memory'

export type RssFeed = {
  id: string
  name: string
  url: string
  enabled: boolean
  builtin: boolean
  last_checked_at: string | null
  last_ok: boolean | null
  last_items: number | null
  last_error: string | null
  last_sample: string | null
  created_at: string
}

export type RssProbeResult = {
  ok: boolean
  items: number
  error: string | null
  sample: string | null
}

function mapFeed(row: Record<string, unknown>): RssFeed {
  return {
    id: String(row.id),
    name: String(row.name),
    url: String(row.url),
    enabled: Number(row.enabled) !== 0,
    builtin: Number(row.builtin) === 1,
    last_checked_at: row.last_checked_at ? String(row.last_checked_at) : null,
    last_ok: row.last_ok == null ? null : Number(row.last_ok) === 1,
    last_items: row.last_items == null ? null : Number(row.last_items),
    last_error: row.last_error ? String(row.last_error) : null,
    last_sample: row.last_sample ? String(row.last_sample) : null,
    created_at: String(row.created_at),
  }
}

export function assertFeedUrl(raw: string): string {
  const url = raw.trim()
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Enter a full http or https link')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Feed link must start with http or https')
  }
  if (url.length > 500) throw new Error('Feed link is too long')
  return url
}

export async function listRssFeeds(): Promise<RssFeed[]> {
  const db = await getDb()
  if (!db) return memoryListRssFeeds()
  const rows = await dbAll<Record<string, unknown>>(
    db,
    `SELECT * FROM rss_feeds ORDER BY builtin DESC, created_at ASC`,
  )
  return rows.map(mapFeed)
}

/** Enabled feed URLs, in list order. Empty when the table is missing. */
export async function listEnabledRssUrls(): Promise<string[]> {
  const feeds = await listRssFeeds()
  return feeds.filter((f) => f.enabled).map((f) => f.url)
}

/**
 * The enabled feed that has gone longest without a fetch.
 * Never-checked rows come first, then the oldest last_checked_at.
 * One call advances the cycle because a successful or failed read
 * stamps last_checked_at.
 */
export async function nextRssFeed(opts?: {
  redditOnly?: boolean
}): Promise<RssFeed | null> {
  const db = await getDb()
  if (!db) {
    const all = memoryListRssFeeds().filter((f) => f.enabled)
    const filtered =
      opts?.redditOnly === true
        ? all.filter((f) => f.url.toLowerCase().includes('reddit.com'))
        : opts?.redditOnly === false
          ? all.filter((f) => !f.url.toLowerCase().includes('reddit.com'))
          : all
    if (!filtered.length) return memoryNextRssFeed()
    return (
      [...filtered].sort((a, b) => {
        if (!a.last_checked_at && b.last_checked_at) return -1
        if (a.last_checked_at && !b.last_checked_at) return 1
        return (a.last_checked_at ?? '').localeCompare(b.last_checked_at ?? '')
      })[0] ?? null
    )
  }
  const filterSql =
    opts?.redditOnly === true
      ? `AND lower(url) LIKE '%reddit.com%'`
      : opts?.redditOnly === false
        ? `AND lower(url) NOT LIKE '%reddit.com%'`
        : ''
  const row = await dbFirst<Record<string, unknown>>(
    db,
    `SELECT * FROM rss_feeds
     WHERE enabled != 0
       ${filterSql}
     ORDER BY (last_checked_at IS NULL) DESC, last_checked_at ASC, created_at ASC
     LIMIT 1`,
  )
  return row ? mapFeed(row) : null
}

export async function addRssFeed(name: string, url: string): Promise<RssFeed> {
  const cleanName = name.trim().slice(0, 80)
  if (!cleanName) throw new Error('Give the feed a name')
  const cleanUrl = assertFeedUrl(url)
  const db = await getDb()
  if (!db) return memoryAddRssFeed(cleanName, cleanUrl)
  const existing = await dbFirst(
    db,
    `SELECT id FROM rss_feeds WHERE url = ?`,
    [cleanUrl],
  )
  if (existing) throw new Error('That feed is already listed')
  const id = newId()
  const created_at = nowIso()
  await dbRun(
    db,
    `INSERT INTO rss_feeds (id, name, url, enabled, builtin, created_at)
     VALUES (?, ?, ?, 1, 0, ?)`,
    [id, cleanName, cleanUrl, created_at],
  )
  return {
    id,
    name: cleanName,
    url: cleanUrl,
    enabled: true,
    builtin: false,
    last_checked_at: null,
    last_ok: null,
    last_items: null,
    last_error: null,
    last_sample: null,
    created_at,
  }
}

export async function setRssFeedEnabled(
  id: string,
  enabled: boolean,
): Promise<void> {
  const db = await getDb()
  if (!db) {
    memorySetRssFeedEnabled(id, enabled)
    return
  }
  await dbRun(db, `UPDATE rss_feeds SET enabled = ? WHERE id = ?`, [
    enabled ? 1 : 0,
    id,
  ])
}

export async function deleteRssFeed(id: string): Promise<void> {
  const db = await getDb()
  if (!db) {
    memoryDeleteRssFeed(id)
    return
  }
  const row = await dbFirst<{ builtin: number }>(
    db,
    `SELECT builtin FROM rss_feeds WHERE id = ?`,
    [id],
  )
  if (!row) return
  if (Number(row.builtin) === 1) {
    throw new Error('Built-in feeds stay in the list. Turn one off instead.')
  }
  await dbRun(db, `DELETE FROM rss_feeds WHERE id = ?`, [id])
}

/** Best-effort. Ingest still succeeds if this feed was never saved. */
export async function recordRssProbe(
  url: string,
  result: RssProbeResult,
): Promise<void> {
  const db = await getDb()
  if (!db) {
    memoryRecordRssProbe(url, result)
    return
  }
  try {
    await dbRun(
      db,
      `UPDATE rss_feeds
       SET last_checked_at = ?, last_ok = ?, last_items = ?, last_error = ?, last_sample = ?
       WHERE url = ?`,
      [
        nowIso(),
        result.ok ? 1 : 0,
        result.items,
        result.error,
        result.sample,
        url,
      ],
    )
  } catch {
    /* table not migrated yet */
  }
}
