import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import {
  deleteMatchRuleFn,
  getMatchBrainFn,
  getMatchLabOptionsFn,
  pingGeminiFn,
  probeMatchFn,
  resolveTeachCoinFn,
  setMatchRuleActiveFn,
  updateMatchBrainFn,
  upsertMatchRuleFn,
} from '#/server/match'
import type { MatchBrain, MatchRule, MatchRuleKind } from '#/data/types'
import { CORE_MATCH_SYSTEM_INSTRUCTION } from '#/modules/index/matchBrief'
import { cn } from '#/lib/cn'

type LabOptions = Awaited<ReturnType<typeof getMatchLabOptionsFn>>
type ProbeResult = Awaited<ReturnType<typeof probeMatchFn>>
type GeminiStatus = Awaited<ReturnType<typeof pingGeminiFn>>

const KIND_LABEL: Record<MatchRuleKind, string> = {
  positive: 'Positive link',
  negative: 'Negative block',
  boost: 'Identifier boost',
}

/** Settings: structured Additional Learning + live lore↔coin probe. */
export function MatchLabPanel({ initial }: { initial: MatchBrain }) {
  const getBrain = useServerFn(getMatchBrainFn)
  const saveBrain = useServerFn(updateMatchBrainFn)
  const upsertRule = useServerFn(upsertMatchRuleFn)
  const setRuleActive = useServerFn(setMatchRuleActiveFn)
  const removeRule = useServerFn(deleteMatchRuleFn)
  const getOptions = useServerFn(getMatchLabOptionsFn)
  const probe = useServerFn(probeMatchFn)
  const pingGemini = useServerFn(pingGeminiFn)
  const resolveCoin = useServerFn(resolveTeachCoinFn)

  const [brain, setBrain] = useState(initial)
  const [minScore, setMinScore] = useState(initial.min_score)
  const [useGemini, setUseGemini] = useState(initial.use_gemini)
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus | null>(null)
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  const [options, setOptions] = useState<LabOptions | null>(null)
  const [narrativeId, setNarrativeId] = useState('')
  const [customLore, setCustomLore] = useState('')
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null)

  const [kind, setKind] = useState<MatchRuleKind>('positive')
  const [phrase, setPhrase] = useState('')
  const [rationale, setRationale] = useState('')
  const [coinQuery, setCoinQuery] = useState('')
  const [coin, setCoin] = useState<{
    symbol: string
    name: string
    address: string | null
  } | null>(null)
  const [filter, setFilter] = useState<'all' | MatchRuleKind>('all')

  useEffect(() => {
    start(async () => {
      try {
        setOptions(await getOptions())
        setGeminiStatus(await pingGemini())
        setBrain(await getBrain())
      } catch {
        /* empty until data */
      }
    })
  }, [getBrain, getOptions, pingGemini])

  const rules = brain.rules ?? []
  const visible =
    filter === 'all' ? rules : rules.filter((rule) => rule.kind === filter)

  function applyBrain(next: MatchBrain) {
    setBrain(next)
    setMinScore(next.min_score)
    setUseGemini(next.use_gemini)
  }

  function onSaveSettings() {
    setMessage(null)
    start(async () => {
      try {
        applyBrain(
          await saveBrain({
            data: { min_score: minScore, use_gemini: useGemini },
          }),
        )
        setMessage('Match settings saved.')
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Save failed')
      }
    })
  }

  function onProbe() {
    setMessage(null)
    start(async () => {
      try {
        const r = await probe({
          data: narrativeId
            ? { narrativeId }
            : { loreText: customLore, coinHook: undefined },
        })
        setProbeResult(r)
        setMessage(
          r.matches.length
            ? `Probe · ${r.matches.length} coin${r.matches.length === 1 ? '' : 's'}`
            : 'Probe · no match',
        )
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Probe failed')
      }
    })
  }

  function onResolveCoin() {
    setMessage(null)
    start(async () => {
      try {
        const hit = await resolveCoin({ data: { query: coinQuery } })
        if (!hit) {
          setMessage('No coin found for that CA or ticker')
          return
        }
        setCoin({
          symbol: hit.symbol,
          name: hit.name,
          address: hit.address,
        })
        setCoinQuery(hit.symbol)
        setMessage(`Bound $${hit.symbol}`)
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Could not resolve coin')
      }
    })
  }

  function onSaveRule() {
    setMessage(null)
    start(async () => {
      try {
        const next = await upsertRule({
          data: {
            kind,
            phrase: phrase || customLore,
            coin_symbol: coin?.symbol ?? '',
            coin_name: coin?.name ?? '',
            coin_address: coin?.address ?? null,
            rationale,
          },
        })
        applyBrain(next)
        setPhrase('')
        setRationale('')
        setCoin(null)
        setCoinQuery('')
        setMessage('Training rule saved — matcher cache refreshed.')
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Could not save rule')
      }
    })
  }

  function onToggle(rule: MatchRule) {
    start(async () => {
      try {
        applyBrain(
          await setRuleActive({ data: { id: rule.id, active: !rule.active } }),
        )
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Update failed')
      }
    })
  }

  function onDelete(rule: MatchRule) {
    start(async () => {
      try {
        applyBrain(await removeRule({ data: { id: rule.id } }))
        setMessage('Rule removed.')
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Delete failed')
      }
    })
  }

  return (
    <section className="space-y-6">
      <div className="panel space-y-4 p-5 md:p-6">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Match Lab</h2>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            Core rules stay fixed in Gemini&apos;s system instruction. Additional
            Learning is the rule log below — positive links, negative blocks, and
            boosts — injected on every match pass.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">Gemini</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {geminiStatus
                ? `${geminiStatus.ok ? 'Reachable' : 'Down'} · ${geminiStatus.model} · ${geminiStatus.note}`
                : 'Checking…'}
            </p>
          </div>
          <button
            type="button"
            className="btn-glass text-xs"
            disabled={pending}
            onClick={() =>
              start(async () => setGeminiStatus(await pingGemini()))
            }
          >
            Test Gemini
          </button>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={useGemini}
              onChange={(e) => setUseGemini(e.target.checked)}
            />
            Use on match
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Min score
            <input
              type="number"
              min={1}
              max={100}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value) || 18)}
              className="w-16 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-foreground"
            />
          </label>
          <button
            type="button"
            className="btn-amber text-xs"
            disabled={pending}
            onClick={onSaveSettings}
          >
            Save
          </button>
        </div>

        <details className="rounded-xl border border-white/8 bg-black/20 px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
            Core Learning (read-only shield)
          </summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-[11px] leading-relaxed text-muted-foreground">
            {CORE_MATCH_SYSTEM_INSTRUCTION}
          </pre>
        </details>
      </div>

      <div className="panel space-y-4 p-5 md:p-6">
        <div>
          <h3 className="text-sm font-semibold">Train a rule</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Paste lore, bind a coin, choose the weight, and write why. That
            rationale is secondary context for Gemini.
          </p>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
            Lore / phrase
          </span>
          <textarea
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            rows={3}
            placeholder="News hook, TikTok cluster, or exact phrase to anchor"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>

        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[14rem] flex-1 space-y-1.5">
            <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
              Coin CA or ticker
            </span>
            <input
              value={coinQuery}
              onChange={(e) => setCoinQuery(e.target.value)}
              placeholder="Paste mint or $TICKER"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
            />
          </label>
          <button
            type="button"
            className="btn-glass text-xs"
            disabled={pending || !coinQuery.trim()}
            onClick={onResolveCoin}
          >
            Bind coin
          </button>
          {coin ? (
            <p className="text-xs text-brand">
              ${coin.symbol}
              {coin.address ? ` · ${coin.address.slice(0, 6)}…` : ''}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ['positive', 'Positive vector link'],
              ['negative', 'Negative exclusion'],
              ['boost', 'Identifier boost'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setKind(id)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-[11px] font-bold tracking-wide',
                kind === id
                  ? 'border-brand/40 bg-brand/15 text-brand'
                  : 'border-white/10 bg-black/25 text-muted-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
            Why (required)
          </span>
          <textarea
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={2}
            placeholder="Historical context Gemini should treat as secondary logic"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>

        <button
          type="button"
          className="btn-amber text-xs"
          disabled={pending}
          onClick={onSaveRule}
        >
          {pending ? 'Saving…' : 'Save training rule'}
        </button>
      </div>

      <div className="panel space-y-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Training log</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {rules.length} {rules.length === 1 ? 'rule' : 'rules'}. Toggle or
              delete flushes the matcher cache immediately.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'positive', 'negative', 'boost'] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide',
                  filter === id
                    ? 'border-brand/40 bg-brand/15 text-brand'
                    : 'border-white/10 text-muted-foreground',
                )}
              >
                {id}
              </button>
            ))}
          </div>
        </div>

        <ul className="space-y-2">
          {visible.map((rule) => (
            <li
              key={rule.id}
              className={cn(
                'rounded-xl border px-3 py-2.5',
                rule.active
                  ? 'border-white/10 bg-black/25'
                  : 'border-white/5 bg-black/10 opacity-60',
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide',
                        rule.kind === 'positive'
                          ? 'bg-signal/15 text-signal'
                          : rule.kind === 'negative'
                            ? 'bg-red-500/15 text-red-400'
                            : 'bg-cool/15 text-cool',
                      )}
                    >
                      {KIND_LABEL[rule.kind]}
                    </span>
                    {rule.coin_symbol ? (
                      <span className="font-semibold text-brand">
                        ${rule.coin_symbol}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-sm text-foreground">{rule.phrase}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {rule.rationale}
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    {rule.created_by ?? 'system'} ·{' '}
                    {new Date(rule.updated_at).toLocaleString()}
                    {rule.coin_address
                      ? ` · ${rule.coin_address.slice(0, 8)}…`
                      : ''}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className="btn-glass text-[11px]"
                    disabled={pending}
                    onClick={() => onToggle(rule)}
                  >
                    {rule.active ? 'Turn off' : 'Turn on'}
                  </button>
                  <button
                    type="button"
                    className="btn-glass text-[11px]"
                    disabled={pending}
                    onClick={() => onDelete(rule)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
          {visible.length === 0 ? (
            <li className="text-xs text-muted-foreground">
              No rules in this filter yet.
            </li>
          ) : null}
        </ul>
      </div>

      <div className="panel space-y-4 p-5 md:p-6">
        <div>
          <h3 className="text-sm font-semibold">Live probe</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Run the current matcher against a Pulse story or pasted lore.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
              Pulse story
            </span>
            <select
              value={narrativeId}
              onChange={(e) => setNarrativeId(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
            >
              <option value="">Custom lore instead</option>
              {(options?.narratives ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title.slice(0, 80)}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
              Custom lore
            </span>
            <textarea
              value={customLore}
              onChange={(e) => setCustomLore(e.target.value)}
              disabled={Boolean(narrativeId)}
              rows={3}
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50 disabled:opacity-40"
            />
          </label>
        </div>
        <button
          type="button"
          className="btn-amber text-xs"
          disabled={pending}
          onClick={onProbe}
        >
          {pending ? 'Running…' : 'Run match probe'}
        </button>
        {probeResult ? (
          <ul className="space-y-2">
            <li className="text-xs text-muted-foreground">
              {probeResult.narrativeTitle}
            </li>
            {probeResult.matches.map((m) => (
              <li
                key={m.launchId}
                className="rounded-xl border border-white/8 bg-black/25 px-3 py-2 text-xs"
              >
                <span className="font-semibold text-brand">${m.symbol}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {m.score} · {m.reasons.join(' · ')}
                </span>
              </li>
            ))}
            {probeResult.matches.length === 0 ? (
              <li className="text-xs text-muted-foreground">No coins matched.</li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {message ? (
        <p className="text-xs text-muted-foreground">{message}</p>
      ) : null}
    </section>
  )
}
