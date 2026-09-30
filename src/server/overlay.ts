import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getNarrativeOverlay } from '#/data/queries/overlay'

const schema = z.object({
  narrativeId: z.string().min(1),
  launchId: z.string().min(1).optional().nullable(),
  /** When false, skip GeckoTerminal (archived / highest shelves). */
  fetchLivePrice: z.boolean().optional(),
})

/** Price vs mentions overlay — GeckoTerminal / ticks + signal engagement. No Alchemy. */
export const getNarrativeOverlayFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => schema.parse(data))
  .handler(async ({ data }) => {
    return getNarrativeOverlay(data.narrativeId, data.launchId, {
      fetchLivePrice: data.fetchLivePrice,
    })
  })
