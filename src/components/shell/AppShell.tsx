import { AtmosphereShader } from '#/components/brand/AtmosphereShader'
import { TopNav } from '#/components/shell/TopNav'

export function AppShell({
  children,
  onRefresh,
  refreshing,
}: {
  children: React.ReactNode
  onRefresh?: () => void
  refreshing?: boolean
}) {
  return (
    <div className="relative min-h-screen overflow-x-hidden bg-background text-foreground">
      <AtmosphereShader />
      <div className="relative z-10 flex min-h-screen flex-col">
        <TopNav onRefresh={onRefresh} refreshing={refreshing} />
        {children}
      </div>
    </div>
  )
}
