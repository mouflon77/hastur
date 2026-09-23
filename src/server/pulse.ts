import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { getCoinsBoard, getPulseBoard } from '#/data/queries/pulse'
import {
  attachNarrativeLaunch,
  attachNarrativeLaunchByQuery,
  detachNarrativeLaunch,
  searchNarrativeCoins,
} from '#/data/queries/narrativeCoins'

export const getPulseFn = createServerFn({ method: 'GET' }).handler(async () => {
  return getPulseBoard()
})

export const getCoinsFn = createServerFn({ method: 'GET' }).handler(async () => {
  return getCoinsBoard()
})

export const searchNarrativeCoinsFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ narrativeId: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }) => searchNarrativeCoins(data.narrativeId))

export const attachNarrativeLaunchFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        narrativeId: z.string().min(1),
        launchId: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    attachNarrativeLaunch(data.narrativeId, data.launchId),
  )

export const detachNarrativeLaunchFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        narrativeId: z.string().min(1),
        launchId: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    detachNarrativeLaunch(data.narrativeId, data.launchId),
  )

export const attachNarrativeLaunchByQueryFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        narrativeId: z.string().min(1),
        query: z.string().min(1).max(120),
        launchId: z.string().min(1).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    attachNarrativeLaunchByQuery(data.narrativeId, data.query, data.launchId),
  )
