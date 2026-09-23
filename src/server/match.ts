import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import {
  addMatchExample,
  deleteMatchExample,
  draftTeachLine,
  getMatchBrain,
  listMatchLabOptions,
  probeMatch,
  resolveTeachCoin,
  saveTeachBatch,
  updateMatchBrain,
} from '#/data/queries/match'

async function requireAdmin() {
  const { requireAdminSession } = await import('#/server/auth.server')
  await requireAdminSession()
}

export const getMatchBrainFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    await requireAdmin()
    return getMatchBrain()
  },
)

export const getMatchLabOptionsFn = createServerFn({ method: 'GET' }).handler(
  async () => {
    await requireAdmin()
    return listMatchLabOptions()
  },
)

const brainSchema = z.object({
  prompt: z.string().min(20).max(20_000).optional(),
  min_score: z.number().int().min(1).max(100).optional(),
  use_gemini: z.boolean().optional(),
})

export const updateMatchBrainFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => brainSchema.parse(data))
  .handler(async ({ data }) => {
    await requireAdmin()
    return updateMatchBrain(data)
  })

export const pingGeminiFn = createServerFn({ method: 'POST' }).handler(
  async () => {
    await requireAdmin()
    const { pingGemini } = await import('#/modules/index/gemini')
    return pingGemini()
  },
)

const teachCoinSchema = z.object({
  symbol: z.string().min(1).max(24),
  name: z.string().max(64).optional(),
  address: z.string().max(88).optional().nullable(),
})

const exampleSchema = z.object({
  label: z.enum(['good', 'bad']),
  lore_text: z.string().min(3).max(2000),
  coin_symbol: z.string().min(2).max(24),
  coin_name: z.string().max(64).optional(),
  coin_address: z.string().max(88).optional().nullable(),
  understanding: z.string().max(400).optional().nullable(),
  note: z.string().max(800).optional().nullable(),
})

export const addMatchExampleFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => exampleSchema.parse(data))
  .handler(async ({ data }) => {
    await requireAdmin()
    return addMatchExample(data)
  })

export const deleteMatchExampleFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    await requireAdmin()
    await deleteMatchExample(data.id)
    return { ok: true }
  })

const probeSchema = z.object({
  narrativeId: z.string().min(1).optional(),
  loreText: z.string().max(4000).optional(),
  coinHook: z.string().max(120).optional(),
})

export const probeMatchFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => probeSchema.parse(data))
  .handler(async ({ data }) => {
    await requireAdmin()
    return probeMatch(data)
  })

export const resolveTeachCoinFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z.object({ query: z.string().min(1).max(120) }).parse(data),
  )
  .handler(async ({ data }) => {
    await requireAdmin()
    return resolveTeachCoin(data.query)
  })

const draftTeachSchema = z.object({
  label: z.enum(['good', 'bad']),
  lore_text: z.string().min(3).max(2000),
  notes: z.string().max(800).optional(),
  coins: z.array(teachCoinSchema).min(1).max(8),
})

export const draftTeachLineFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => draftTeachSchema.parse(data))
  .handler(async ({ data }) => {
    await requireAdmin()
    return draftTeachLine(data)
  })

const saveTeachSchema = z.object({
  label: z.enum(['good', 'bad']),
  lore_text: z.string().min(3).max(2000),
  notes: z.string().max(800).optional().nullable(),
  understanding: z.string().min(8).max(400),
  directives: z.array(z.string().max(160)).max(8).optional(),
  appendDirectives: z.boolean().optional(),
  coins: z.array(teachCoinSchema).min(1).max(8),
})

export const saveTeachBatchFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => saveTeachSchema.parse(data))
  .handler(async ({ data }) => {
    await requireAdmin()
    return saveTeachBatch(data)
  })
