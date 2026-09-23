import { createServerFn } from '@tanstack/react-start'
import { getFeedTape } from '#/data/queries/pulse'

export const getFeedFn = createServerFn({ method: 'GET' }).handler(async () => {
  return getFeedTape()
})
