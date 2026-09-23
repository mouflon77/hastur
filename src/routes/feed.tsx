import { createFileRoute, redirect } from '@tanstack/react-router'

/** Feed renamed to Pulse — keep old URL working. */
export const Route = createFileRoute('/feed')({
  beforeLoad: () => {
    throw redirect({ to: '/pulse' })
  },
})
