export function SettingsSection({
  title,
  hint,
  children,
}: {
  title: string
  hint: string
  children: React.ReactNode
}) {
  return (
    <details className="panel group">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-5 py-4 marker:content-none [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-sm font-semibold tracking-tight">{title}</span>
          <span className="mt-1 block max-w-xl text-xs text-muted-foreground">
            {hint}
          </span>
        </span>
        <span className="mt-0.5 shrink-0 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase group-open:hidden">
          Show
        </span>
        <span className="mt-0.5 hidden shrink-0 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase group-open:inline">
          Hide
        </span>
      </summary>
      <div className="border-t border-white/8 px-5 py-4 md:px-6">{children}</div>
    </details>
  )
}
