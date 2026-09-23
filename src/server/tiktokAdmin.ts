import { createServerFn } from '@tanstack/react-start'
import { probeTikTokHosts } from '#/modules/ingest/tiktok'
import { requireAdminSession } from '#/server/auth'

/** Admin: probe configured TikTok RapidAPI hosts (1 light call each). */
export const checkTikTokApisFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    await requireAdminSession()
    return probeTikTokHosts()
  },
)
