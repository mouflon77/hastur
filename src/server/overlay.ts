import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getNarrativeOverlay } from '#/data/queries/overlay'
import { applyExternalValuation } from '#/modules/index/launchValuation'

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

const valuationSchema = z.object({
  launchId: z.string().min(1),
  fdvUsd: z.number().positive().nullable().optional(),
  athFdvUsd: z.number().positive().nullable().optional(),
})

/** Persist FDV / ATH from a browser Gecko read. */
export const recordLaunchValuationFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => valuationSchema.parse(data))
  .handler(async ({ data }) => {
    await applyExternalValuation(data.launchId, {
      fdvUsd: data.fdvUsd,
      athFdvUsd: data.athFdvUsd,
    })
    return { ok: true as const }
  })
