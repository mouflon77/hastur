import { createServerFn } from '@tanstack/react-start'
import { runChainPass } from '#/modules/index/chainPass'
import { runLifecyclePass } from '#/modules/index/lifecycle'

/** Full Alchemy pass: launches + lifecycle (15-minute cadence). */
export const runChainPassFn = createServerFn({ method: 'POST' }).handler(
  async () => runChainPass(),
)

/** Lifecycle only (prices / ATH / dust) — kept for Settings one-shot. */
export const runLifecycleFn = createServerFn({ method: 'POST' }).handler(
  async () => runLifecyclePass(),
)
