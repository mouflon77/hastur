import { useState } from 'react'
import type { LifecycleSettings } from '#/data/types'

export function SettingsForm({
  initial,
  onSave,
}: {
  initial: LifecycleSettings
  onSave: (patch: Partial<LifecycleSettings>) => Promise<void>
}) {
  const [form, setForm] = useState({
    ath_multiple: Number(initial.ath_multiple),
    dust_drawdown_pct: Number(initial.dust_drawdown_pct),
    dust_idle_hours: Number(initial.dust_idle_hours),
    dust_max_mcap_usd: Number(initial.dust_max_mcap_usd),
    tick_interval_minutes: Number(initial.tick_interval_minutes),
  })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setMessage(null)
    try {
      await onSave(form)
      setMessage('Saved. Next lifecycle pass will apply these thresholds.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="panel max-w-xl space-y-5 p-5 md:p-6">
      <Field
        label="ATH multiple"
        hint="Stage flips to ATH when price ≥ first price × this."
        value={form.ath_multiple}
        onChange={(v) => setForm((f) => ({ ...f, ath_multiple: v }))}
      />
      <Field
        label="Dust drawdown %"
        hint="A real price this far under its ATH is Dust."
        value={form.dust_drawdown_pct}
        onChange={(v) => setForm((f) => ({ ...f, dust_drawdown_pct: v }))}
      />
      <Field
        label="Dust idle hours"
        hint="No real price for this long, after launch, is Dust. The first day is the new-coin window."
        value={form.dust_idle_hours}
        onChange={(v) => setForm((f) => ({ ...f, dust_idle_hours: v }))}
      />
      <Field
        label="Dust max mcap USD"
        hint="Kept for the threshold. Dust itself is the drawdown, a day with no real price, or 7 days."
        value={form.dust_max_mcap_usd}
        onChange={(v) => setForm((f) => ({ ...f, dust_max_mcap_usd: v }))}
      />
      <Field
        label="Tick interval minutes"
        hint="Stored threshold. The coins cron itself runs every 2 minutes."
        value={form.tick_interval_minutes}
        onChange={(v) => setForm((f) => ({ ...f, tick_interval_minutes: v }))}
      />

      <button type="submit" disabled={saving} className="btn-amber">
        {saving ? 'Saving…' : 'Save settings'}
      </button>
      {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
      <p className="text-xs text-muted-foreground">
        Changes apply on the next lifecycle / chain pass.
      </p>
    </form>
  )
}

function Field({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint: string
  value: number
  onChange: (v: number) => void
}) {
  return (
    <label className="block">
      <span className="text-sm font-semibold">{label}</span>
      <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 w-full rounded-full border border-white/10 bg-surface px-4 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
      />
    </label>
  )
}
