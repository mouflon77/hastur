import { createServerFn } from '@tanstack/react-start'
import { runRefreshIndex } from '#/modules/index/refresh'

/** Manual Feed refresh — includes chain/demo fill. */
export const refreshIndexFn = createServerFn({ method: 'POST' }).handler(
  async () => runRefreshIndex({ chain: true }),
)

/**
 * 5-minute mention cadence — TikTok (Creative Center) + social only.
 * Skips Alchemy so scheduled ticks do not burn RPC quota.
 */
export const tickMentionsFn = createServerFn({ method: 'POST' }).handler(
  async () => runRefreshIndex({ chain: false }),
)
