import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import { HASTUR_LAUNCH_DND } from '#/components/pulse/AdminCoinRail'
import {
  analyzeMemecoinFn,
  deleteMatchRuleFn,
  getMatchBrainFn,
  pingGeminiFn,
  resolveTeachCoinFn,
  saveTeachBatchFn,
  setMatchRuleActiveFn,
  updateMatchBrainFn,
  upsertMatchRuleFn,
} from '#/server/match'
import type { MemecoinAnalysisResult } from '#/data/queries/match'
import type { MatchBrain, MatchRule, MatchRuleKind } from '#/data/types'
import { CORE_MATCH_SYSTEM_INSTRUCTION } from '#/modules/index/matchBrief'
import { cn } from '#/lib/cn'

type GeminiStatus = Awaited<ReturnType<typeof pingGeminiFn>>

const KIND_LABEL: Record<MatchRuleKind, string> = {
  positive: 'Positive link',
  negative: 'Negative block',
  boost: 'Identifier boost',
}

/** Settings: structured Additional Learning for lore↔coin matching. */
export function MatchLabPanel({ initial }: { initial: MatchBrain }) {
  const getBrain = useServerFn(getMatchBrainFn)
  const saveBrain = useServerFn(updateMatchBrainFn)
  const upsertRule = useServerFn(upsertMatchRuleFn)
  const setRuleActive = useServerFn(setMatchRuleActiveFn)
  const removeRule = useServerFn(deleteMatchRuleFn)
  const pingGemini = useServerFn(pingGeminiFn)
  const resolveCoin = useServerFn(resolveTeachCoinFn)
  const analyzeCoin = useServerFn(analyzeMemecoinFn)
  const saveTeach = useServerFn(saveTeachBatchFn)

  const [brain, setBrain] = useState(initial)
  const [minScore, setMinScore] = useState(initial.min_score)
  const [useGemini, setUseGemini] = useState(initial.use_gemini)
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus | null>(null)
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  const [dropQuery, setDropQuery] = useState('')
  const [dropActive, setDropActive] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisResult, setAnalysisResult] =
    useState<MemecoinAnalysisResult | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)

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
        setGeminiStatus(await pingGemini())
        setBrain(await getBrain())
      } catch {
        /* empty until data */
      }
    })
  }, [getBrain, pingGemini])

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
    const lore = phrase.trim()
    const why = rationale.trim()
    if (!lore) {
      setMessage('Add a lore phrase before saving.')
      return
    }
    if (why.length < 3) {
      setMessage('Add a short reason (at least a few words).')
      return
    }
    if (kind !== 'boost' && !coin) {
      setMessage('Bind a coin first (CA or ticker), then save.')
      return
    }
    start(async () => {
      try {
        const next = await upsertRule({
          data: {
            kind,
            phrase: lore,
            coin_symbol: coin?.symbol ?? '',
            coin_name: coin?.name ?? '',
            coin_address: coin?.address ?? null,
            rationale: why,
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

  function runAnalyze(targetQuery: string) {
    const q = targetQuery.trim()
    if (!q) return
    setAnalysisError(null)
    setAnalyzing(true)
    start(async () => {
      try {
        const res = await analyzeCoin({ data: { query: q } })
        setAnalysisResult(res)
        setDropQuery(`$${res.launch.symbol}`)
      } catch (e) {
        setAnalysisError(e instanceof Error ? e.message : 'Analysis failed')
      } finally {
        setAnalyzing(false)
      }
    })
  }

  function onTrainFromAnalysis() {
    if (!analysisResult) return
    setMessage(null)
    const { launch, analysis } = analysisResult
    start(async () => {
      try {
        const next = await saveTeach({
          data: {
            label: 'good',
            lore_text:
              analysis.suggestedPhrase ||
              launch.storyText ||
              `${launch.name} $${launch.symbol}`,
            notes: `Archetype: ${analysis.archetype} (Meme Fit ${analysis.memeFitScore}/100)`,
            understanding: analysis.suggestedRationale,
            coins: [
              {
                symbol: launch.symbol,
                name: launch.name,
                address: launch.address,
              },
            ],
          },
        })
        applyBrain(next)
        setMessage(
          `Saved $${launch.symbol} (${analysis.archetype}) to Match Brain (positive example + training rule).`,
        )
      } catch (e) {
        setMessage(
          e instanceof Error ? e.message : 'Could not save to Match Brain',
        )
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
              className="accent-brand"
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
            Core Learning (read-only)
          </summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-[11px] text-muted-foreground">
            {CORE_MATCH_SYSTEM_INSTRUCTION}
          </pre>
        </details>
      </div>

      <div
        onDragOver={(e) => {
          if ([...e.dataTransfer.types].includes(HASTUR_LAUNCH_DND)) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
            setDropActive(true)
          }
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDropActive(false)
          const launchId = e.dataTransfer.getData(HASTUR_LAUNCH_DND)
          if (launchId) runAnalyze(launchId)
        }}
        className={cn(
          'panel space-y-4 p-5 transition-colors md:p-6',
          dropActive && 'ring-2 ring-brand/80 bg-brand/5',
        )}
      >
        <div>
          <h3 className="text-sm font-semibold">
            Drop Good Memecoins · DNA &amp; Narrative Analyzer
          </h3>
          <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
            Drop a strong memecoin here or paste its CA / $TICKER. hastur
            inspects its X story, archetype, and whether a matching narrative is
            live on the board, then lets you save its pattern into the Match
            Brain in one click.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[16rem] flex-1 space-y-1.5">
            <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
              Coin CA or $TICKER
            </span>
            <input
              value={dropQuery}
              onChange={(e) => setDropQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  runAnalyze(dropQuery)
                }
              }}
              placeholder="Paste Solana / 0x CA, $TICKER, or drag a coin chip here…"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
            />
          </label>
          <button
            type="button"
            className="btn-amber text-xs"
            disabled={analyzing || pending || !dropQuery.trim()}
            onClick={() => runAnalyze(dropQuery)}
          >
            {analyzing ? 'Analyzing…' : 'Analyze memecoin'}
          </button>
        </div>

        {analysisError ? (
          <p className="text-xs text-red-400">{analysisError}</p>
        ) : null}

        {analysisResult ? (
          <div className="space-y-4 rounded-2xl border border-white/10 bg-black/30 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base font-bold text-brand">
                    ${analysisResult.launch.symbol}
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    {analysisResult.launch.name}
                  </span>
                  <span className="rounded-full border border-brand/35 bg-brand/15 px-2.5 py-0.5 text-[11px] font-bold text-brand">
                    {analysisResult.analysis.archetype}
                  </span>
                  <span
                    className={cn(
                      'rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold',
                      analysisResult.analysis.memeFitScore >= 70
                        ? 'border-signal/40 bg-signal/15 text-signal'
                        : analysisResult.analysis.memeFitScore >= 45
                          ? 'border-cool/40 bg-cool/15 text-cool'
                          : 'border-amber-500/40 bg-amber-500/15 text-amber-300',
                    )}
                  >
                    Meme Fit {analysisResult.analysis.memeFitScore}/100
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                  {analysisResult.launch.venue} · {analysisResult.launch.chain}{' '}
                  · {analysisResult.launch.address}
                  {analysisResult.launch.ath_fdv_usd
                    ? ` · ATH FDV $${Math.round(analysisResult.launch.ath_fdv_usd).toLocaleString()}`
                    : ''}
                </p>
              </div>

              <button
                type="button"
                disabled={pending}
                onClick={onTrainFromAnalysis}
                className="btn-amber text-xs"
              >
                Save to Match Brain
              </button>
            </div>

            <p className="text-xs leading-relaxed text-foreground/90">
              {analysisResult.analysis.verdict}
            </p>

            {analysisResult.launch.storyText ? (
              <div className="rounded-xl border border-white/8 bg-black/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
                    Indexed Token Story (
                    {analysisResult.launch.storyFrom === 'status'
                      ? 'Linked X Post'
                      : 'Profile / Description'}
                    )
                  </span>
                  {analysisResult.launch.socialUrl ? (
                    <a
                      href={analysisResult.launch.socialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-brand hover:underline"
                    >
                      Open X link
                    </a>
                  ) : null}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {analysisResult.launch.storyText}
                </p>
              </div>
            ) : (
              <p className="text-xs text-amber-300/90">
                No X post or description story indexed on this token — shell
                ticker only.
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/8 bg-black/25 p-3">
                <p className="text-[10px] font-bold tracking-wide text-signal uppercase">
                  Why it works as a memecoin
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                  {analysisResult.analysis.strengths.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-white/8 bg-black/25 p-3">
                <p className="text-[10px] font-bold tracking-wide text-amber-300 uppercase">
                  Risks / Gaps
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                  {analysisResult.analysis.weaknesses.length > 0 ? (
                    analysisResult.analysis.weaknesses.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))
                  ) : (
                    <li>Clear X narrative and ticker identity.</li>
                  )}
                </ul>
              </div>
            </div>

            <div className="rounded-xl border border-white/8 bg-black/25 p-3 space-y-2">
              <p className="text-[10px] font-bold tracking-wide text-brand uppercase">
                Narrative Status on Board
              </p>
              <p className="text-xs text-muted-foreground">
                {analysisResult.analysis.narrativeConnection}
              </p>

              {analysisResult.attachedNarratives.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] font-semibold text-foreground/80">
                    Attached Narrative(s):
                  </p>
                  {analysisResult.attachedNarratives.map((n) => (
                    <div
                      key={n.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand/25 bg-brand/5 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium text-foreground">
                        {n.title}
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-brand">
                          R₀ {n.r0 != null ? n.r0.toFixed(2) : '—'}
                        </span>
                        <span className="text-signal">
                          {n.v_abn != null ? `${n.v_abn.toFixed(1)}×` : '—'}
                        </span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase">
                          {n.stage}
                        </span>
                        {n.memeFitLabel ? (
                          <span className="rounded-full bg-signal/15 px-2 py-0.5 text-[10px] text-signal">
                            {n.memeFitLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {analysisResult.candidateNarratives.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[10px] font-semibold text-foreground/80">
                    Closest Board Candidate(s):
                  </p>
                  {analysisResult.candidateNarratives.map((n) => (
                    <div
                      key={n.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-muted-foreground">{n.title}</span>
                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-brand">
                          R₀ {n.r0 != null ? n.r0.toFixed(2) : '—'}
                        </span>
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] uppercase">
                          {n.stage}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div className="panel space-y-4 p-5 md:p-6">
        <div>
          <h3 className="text-sm font-semibold">Train a rule</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Phrase → coin binding with a short reason Gemini treats as secondary
            logic.
          </p>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
            Lore phrase
          </span>
          <input
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            placeholder="What the story says that should bind this mint"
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
          disabled={
            pending ||
            !phrase.trim() ||
            rationale.trim().length < 3 ||
            (kind !== 'boost' && !coin)
          }
          onClick={onSaveRule}
        >
          {pending ? 'Saving…' : 'Save training rule'}
        </button>
      </div>

      <div className="panel space-y-4 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Training log</h3>
          <div className="flex flex-wrap gap-1">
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
                {id === 'all' ? 'All' : KIND_LABEL[id]}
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
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold">
                    <span className="text-brand">{KIND_LABEL[rule.kind]}</span>
                    {rule.coin_symbol ? (
                      <span className="text-muted-foreground">
                        {' '}
                        · ${rule.coin_symbol}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-xs text-foreground">{rule.phrase}</p>
                  {rule.rationale ? (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {rule.rationale}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1.5">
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

      {message ? (
        <p className="text-xs text-muted-foreground">{message}</p>
      ) : null}
    </section>
  )
}
