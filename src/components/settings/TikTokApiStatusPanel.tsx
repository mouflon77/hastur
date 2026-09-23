import { useServerFn } from '@tanstack/react-start'
import { useState, useTransition } from 'react'
import { checkTikTokApisFn } from '#/server/tiktokAdmin'
import type { TikTokHostStatus } from '#/modules/ingest/tiktok'
import { cn } from '#/lib/cn'

export function TikTokApiStatusPanel() {
  const check = useServerFn(checkTikTokApisFn)
  const [pending, start] = useTransition()
  const [keyPresent, setKeyPresent] = useState<boolean | null>(null)
  const [hosts, setHosts] = useState<TikTokHostStatus[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  function run() {
    setError(null)
    start(async () => {
      try {
        const r = await check()
        setKeyPresent(r.keyPresent)
        setHosts(r.hosts)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Probe failed')
      }
    })
  }

  return (
    <section className="panel space-y-4 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">TikTok API status</h2>
          <p className="mt-1 max-w-xl text-xs text-muted-foreground">
            Ingest is off by default (`TIKTOK_INGEST_ENABLED`). Probe still works for
            debugging hosts. Creative Center Trends are deprecated upstream — need api23
            or Flai before turning ingest back on.
          </p>
        </div>
        <button type="button" className="btn-glass" disabled={pending} onClick={run}>
          {pending ? 'Checking…' : 'Check APIs'}
        </button>
      </div>

      {keyPresent === false ? (
        <p className="text-xs text-risk">RAPIDAPI_KEY is missing in env.</p>
      ) : null}
      {error ? <p className="text-xs text-risk">{error}</p> : null}

      {hosts ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-muted-foreground">
                <th className="py-2 pr-3 font-semibold">Host / lane</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 pr-3 font-semibold">Quota hint</th>
                <th className="py-2 font-semibold">Note</th>
              </tr>
            </thead>
            <tbody>
              {hosts.map((h) => (
                <tr key={h.host} className="border-b border-white/5 align-top">
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-foreground">{h.role}</div>
                    <div className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground">
                      {h.host}
                    </div>
                  </td>
                  <td className="py-3 pr-3">
                    <StatusPill host={h} />
                  </td>
                  <td className="py-3 pr-3 tabular-nums text-muted-foreground">
                    {h.limit != null && h.remaining != null ? (
                      <>
                        {h.remaining} / {h.limit} left
                        {h.limit > 0 ? (
                          <span className="mt-0.5 block text-[10px]">
                            {Math.round((1 - h.remaining / h.limit) * 100)}% used
                            (header)
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-[10px]">
                        No quota headers — check RapidAPI dashboard
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-muted-foreground">{h.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {hosts[0]?.checkedAt ? (
            <p className="mt-3 text-[10px] text-muted-foreground">
              Checked {new Date(hosts[0].checkedAt).toLocaleString()}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Click <span className="text-foreground">Check APIs</span> to probe (uses a small
          amount of quota).
        </p>
      )}
    </section>
  )
}

function StatusPill({ host }: { host: TikTokHostStatus }) {
  let label = 'Unknown'
  let tone = 'bg-white/10 text-muted-foreground'
  if (host.skipped) {
    label = 'Skipped'
  } else if (!host.configured) {
    label = 'Not configured'
  } else if (host.status === 429 || /quota|exhausted|rate limit/i.test(host.note)) {
    label = 'Quota / limited'
    tone = 'bg-risk/15 text-risk'
  } else if (host.status === 403) {
    label = 'Forbidden'
    tone = 'bg-risk/15 text-risk'
  } else if (host.ok) {
    label = 'OK'
    tone = 'bg-signal/15 text-signal'
  } else if (host.status >= 200 && host.status < 300) {
    label = 'Empty'
    tone = 'bg-brand/15 text-brand'
  } else if (host.status > 0) {
    label = `HTTP ${host.status}`
    tone = 'bg-risk/15 text-risk'
  } else {
    label = 'Down'
    tone = 'bg-risk/15 text-risk'
  }
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase',
        tone,
      )}
    >
      {label}
    </span>
  )
}
