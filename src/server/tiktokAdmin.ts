import { createServerFn } from '@tanstack/react-start'
import { probeTikTokHosts } from '#/modules/ingest/tiktok'

/** Admin: probe configured TikTok RapidAPI hosts (1 light call each). */
export const checkTikTokApisFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    const { requireAdminSession } = await import('#/server/auth.server')
    await requireAdminSession()
    return probeTikTokHosts()
  },
)
