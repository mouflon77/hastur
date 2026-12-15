import { AtmosphereShader } from '#/components/brand/AtmosphereShader'
import { CookieNotice } from '#/components/shell/CookieNotice'
import { ReturnVisits } from '#/components/shell/ReturnVisits'
import { SiteFooter } from '#/components/shell/SiteFooter'
import { TopNav } from '#/components/shell/TopNav'
import { SolanaWalletProvider } from '#/components/wallet/SolanaWalletProvider'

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
    <SolanaWalletProvider>
      <div className="relative min-h-screen bg-background text-foreground">
        <AtmosphereShader />
        <div className="relative z-10 flex min-h-screen flex-col">
          <TopNav onRefresh={onRefresh} refreshing={refreshing} />
          {children}
          <SiteFooter />
          <ReturnVisits />
          <CookieNotice />
        </div>
      </div>
    </SolanaWalletProvider>
  )
}
