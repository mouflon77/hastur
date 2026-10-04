import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  addRssFeed,
  deleteRssFeed,
  listRssFeeds,
  setRssFeedEnabled,
  type RssFeed,
} from '#/data/queries/rssFeeds'

async function requireAdmin() {
  const { requireAdminSession } = await import('#/server/auth.server')
  await requireAdminSession()
}

export const listRssFeedsFn = createServerFn({ method: 'GET' }).handler(
  async (): Promise<RssFeed[]> => {
    await requireAdmin()
    return listRssFeeds()
  },
)

export const addRssFeedFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        name: z.string().trim().min(1).max(80),
        url: z.string().trim().min(8).max(500),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    await requireAdmin()
    const feed = await addRssFeed(data.name, data.url)
    const { readNewsFeed } = await import('#/modules/ingest/news')
    await readNewsFeed(feed.url)
    const feeds = await listRssFeeds()
    return feeds.find((f) => f.id === feed.id) ?? feed
  })

export const setRssFeedEnabledFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().min(1).max(80),
        enabled: z.boolean(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    await requireAdmin()
    await setRssFeedEnabled(data.id, data.enabled)
    return { ok: true }
  })

export const deleteRssFeedFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ id: z.string().min(1).max(80) }).parse(data),
  )
  .handler(async ({ data }) => {
    await requireAdmin()
    await deleteRssFeed(data.id)
    return { ok: true }
  })

/** Fetch each enabled feed and store whether it returned headlines. No ingest. */
export const probeRssFeedsFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    await requireAdmin()
    const { readNewsFeed } = await import('#/modules/ingest/news')
    const feeds = await listRssFeeds()
    const enabled = feeds.filter((f) => f.enabled).slice(0, 20)
    await Promise.all(enabled.map((feed) => readNewsFeed(feed.url)))
    return listRssFeeds()
  },
)
