import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import {
  deleteMatchExampleFn,
  draftTeachLineFn,
  getMatchBrainFn,
  getMatchLabOptionsFn,
  pingGeminiFn,
  probeMatchFn,
  resolveTeachCoinFn,
  saveTeachBatchFn,
  updateMatchBrainFn,
} from '#/server/match'
import type { MatchBrain, MatchExampleLabel } from '#/data/types'
import { cn } from '#/lib/cn'

type LabOptions = Awaited<ReturnType<typeof getMatchLabOptionsFn>>
type ProbeResult = Awaited<ReturnType<typeof probeMatchFn>>
type GeminiStatus = Awaited<ReturnType<typeof pingGeminiFn>>

type TeachCoin = {
  symbol: string
  name: string
  address: string | null
  venue?: string
}

/** Settings: editable match brief, Gemini, learning feed, live lore↔coin probe. */
export function MatchLabPanel({ initial }: { initial: MatchBrain }) {
  const getBrain = useServerFn(getMatchBrainFn)
  const saveBrain = useServerFn(updateMatchBrainFn)
  const delExample = useServerFn(deleteMatchExampleFn)
  const getOptions = useServerFn(getMatchLabOptionsFn)
  const probe = useServerFn(probeMatchFn)
  const pingGemini = useServerFn(pingGeminiFn)
  const resolveCoin = useServerFn(resolveTeachCoinFn)
  const draftTeach = useServerFn(draftTeachLineFn)
  const saveTeach = useServerFn(saveTeachBatchFn)

  const [brain, setBrain] = useState(initial)
  const [prompt, setPrompt] = useState(initial.prompt)
  const [minScore, setMinScore] = useState(initial.min_score)
  const [useGemini, setUseGemini] = useState(initial.use_gemini)
  const [geminiStatus, setGeminiStatus] = useState<GeminiStatus | null>(null)
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  const [options, setOptions] = useState<LabOptions | null>(null)
  const [narrativeId, setNarrativeId] = useState('')
  const [customLore, setCustomLore] = useState('')
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null)

  // Teach flow
  const [exLabel, setExLabel] = useState<MatchExampleLabel>('good')
  const [exLore, setExLore] = useState('')
  const [exNote, setExNote] = useState('')
  const [exCoins, setExCoins] = useState<TeachCoin[]>([])
  const [coinQuery, setCoinQuery] = useState('')
  const [understanding, setUnderstanding] = useState('')
  const [directivesText, setDirectivesText] = useState('')
  const [appendDirectives, setAppendDirectives] = useState(true)
  const [draftReady, setDraftReady] = useState(false)

  useEffect(() => {
    start(async () => {
      try {
        setOptions(await getOptions())
        setGeminiStatus(await pingGemini())
      } catch {
        /* empty until data */
      }
    })
  }, [getOptions, pingGemini])

  function onSaveBrief() {
    setMessage(null)
    start(async () => {
      try {
        const next = await saveBrain({
          data: { prompt, min_score: minScore, use_gemini: useGemini },
        })
        setBrain(next)
        setPrompt(next.prompt)
        setMessage('Match brief saved — used on next Refresh / chain pass.')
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
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Probe failed')
      }
    })
  }

  function useProbeLoreForTeach() {
    if (!probeResult) return
    setExLore(probeResult.narrativeTitle)
    setMessage('Lore copied into Teach — add CAs / coins and draft the line.')
  }

  function onAddCoinFromQuery() {
    setMessage(null)
    const q = coinQuery.trim()
    if (!q) return
    start(async () => {
      try {
        const hit = await resolveCoin({ data: { query: q } })
        if (hit) {
          addTeachCoin({
            symbol: hit.symbol,
            name: hit.name,
            address: hit.address,
            venue: hit.venue,
          })
          setCoinQuery('')
          setDraftReady(false)
          setMessage(
            `Added $${hit.symbol} · ${hit.venue}${hit.chain ? `/${hit.chain}` : ''} — use full CA if this is the wrong chain.`,
          )
          return
        }
        // Manual: treat as symbol or raw CA
        const looksLikeCa =
          q.length >= 32 || (q.startsWith('0x') && q.length >= 40)
        if (looksLikeCa) {
          addTeachCoin({
            symbol: q.slice(0, 6).toUpperCase(),
            name: '',
            address: q,
          })
        } else {
          addTeachCoin({
            symbol: q.replace(/^\$/, '').toUpperCase(),
            name: '',
            address: null,
          })
        }
        setCoinQuery('')
        setDraftReady(false)
        setMessage(
          'Coin not in index yet — saved as typed. Prefer pasting a known CA when possible.',
        )
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Resolve failed')
      }
    })
  }

  function addTeachCoin(coin: TeachCoin) {
    setExCoins((prev) => {
      const key = (coin.address || coin.symbol).toLowerCase()
      if (
        prev.some((c) => (c.address || c.symbol).toLowerCase() === key)
      ) {
        return prev
      }
      return [...prev, coin]
    })
  }

  function onDraft() {
    setMessage(null)
    start(async () => {
      try {
        const r = await draftTeach({
          data: {
            label: exLabel,
            lore_text: exLore,
            notes: exNote || undefined,
            coins: exCoins.map((c) => ({
              symbol: c.symbol,
              name: c.name || undefined,
              address: c.address,
            })),
          },
        })
        setUnderstanding(r.understanding)
        setDirectivesText(r.directives.join('\n'))
        setDraftReady(true)
        setMessage('Draft ready — edit the line if needed, then approve & save.')
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Draft failed')
      }
    })
  }

  function onApproveSave() {
    setMessage(null)
    start(async () => {
      try {
        const directives = directivesText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
        const next = await saveTeach({
          data: {
            label: exLabel,
            lore_text: exLore,
            notes: exNote || null,
            understanding,
            directives,
            appendDirectives,
            coins: exCoins.map((c) => ({
              symbol: c.symbol,
              name: c.name || undefined,
              address: c.address,
            })),
          },
        })
        setBrain(next)
        setPrompt(next.prompt)
        setExLore('')
        setExNote('')
        setExCoins([])
        setUnderstanding('')
        setDirectivesText('')
        setDraftReady(false)
        setMessage(
          exLabel === 'good'
            ? `Saved ${exCoins.length} GOOD example(s) + understanding line.`
            : `Saved ${exCoins.length} BAD example(s) + understanding line.`,
        )
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'Save failed')
      }
    })
  }

  const canDraft = exLore.trim().length >= 3 && exCoins.length > 0
  const canSave = draftReady && understanding.trim().length >= 8 && canDraft

  return (
    <section className="panel space-y-6 p-5 md:p-6">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Match lab · lore ↔ coins</h2>
        <p className="mt-1 max-w-2xl text-xs text-muted-foreground">
          Rules + Gemini score TikTok/news lore against pump.fun / Pons mints. Teach with
          CA + notes; Gemini drafts a one-line understanding for you to approve.
        </p>
      </div>

      {/* Gemini */}
      <div className="rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Gemini API
            </h3>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {geminiStatus?.keyPresent
                ? `${geminiStatus.ok ? 'Connected' : 'Key set but failed'} · model ${geminiStatus.model}`
                : 'No GEMINI_API_KEY in env yet'}
            </p>
            {geminiStatus?.note ? (
              <p className="mt-0.5 text-[11px] text-muted-foreground/80">{geminiStatus.note}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="btn-glass"
            disabled={pending}
            onClick={() =>
              start(async () => setGeminiStatus(await pingGemini()))
            }
          >
            Test Gemini
          </button>
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-4 text-[11px] text-muted-foreground">
          <li>
            Open{' '}
            <a
              className="text-brand underline"
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
            >
              Google AI Studio → API keys
            </a>{' '}
            and create a key (new project / billing account is fine).
          </li>
          <li>
            Click{' '}
            <a
              className="text-brand underline"
              href="https://ai.google.dev/gemini-api/docs/billing"
              target="_blank"
              rel="noreferrer"
            >
              Set up billing
            </a>{' '}
            — prepaid min ~$5 on Paid Tier.
          </li>
          <li>
            Put the key in <code className="text-brand">.env</code> as{' '}
            <code className="text-brand">GEMINI_API_KEY=…</code> and restart the
            app.
          </li>
        </ol>
        <label className="mt-3 flex items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={useGemini}
            onChange={(e) => setUseGemini(e.target.checked)}
            className="rounded border-white/20"
          />
          Use Gemini on match / rematch (falls back to rules if key missing)
        </label>
      </div>

      {/* Prompt */}
      <div>
        <label className="text-xs font-semibold text-foreground">
          Match brief (prompt)
        </label>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Freeform rules plus machine lines:{' '}
          <code className="text-brand">ALIAS phrase =&gt; SYMBOL</code>,{' '}
          <code className="text-brand">BOOST phrase</code>,{' '}
          <code className="text-brand">BLOCK SYMBOL</code>
        </p>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={14}
          className="mt-2 w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 font-mono text-[11px] leading-relaxed text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
        />
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs font-semibold">Min score</span>
            <input
              type="number"
              min={1}
              max={100}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="mt-1 block w-24 rounded-full border border-white/10 bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            />
          </label>
          <button
            type="button"
            className="btn-amber"
            disabled={pending}
            onClick={onSaveBrief}
          >
            {pending ? 'Saving…' : 'Save brief'}
          </button>
        </div>
      </div>

      {/* Live probe */}
      <div className="border-t border-white/8 pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Live probe
        </h3>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Pick a lore card or paste text — see which coins score and why
          (near-misses included).
        </p>
        <div className="mt-3 flex flex-col gap-3 md:flex-row">
          <label className="block flex-1">
            <span className="text-xs font-semibold">Pulse lore</span>
            <select
              value={narrativeId}
              onChange={(e) => setNarrativeId(e.target.value)}
              className="mt-1 w-full rounded-full border border-white/10 bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            >
              <option value="">— custom text below —</option>
              {(options?.narratives ?? []).map((n) => (
                <option key={n.id} value={n.id}>
                  {n.title.slice(0, 80)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {!narrativeId ? (
          <textarea
            value={customLore}
            onChange={(e) => setCustomLore(e.target.value)}
            placeholder="Paste TikTok hashtag / lore text…"
            rows={3}
            className="mt-3 w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 text-sm outline-none focus:border-brand"
          />
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-glass"
            disabled={pending}
            onClick={onProbe}
          >
            Run match probe
          </button>
          {probeResult ? (
            <button
              type="button"
              className="btn-glass"
              onClick={useProbeLoreForTeach}
            >
              Teach this lore ↓
            </button>
          ) : null}
        </div>

        {probeResult ? (
          <div className="mt-4 space-y-2">
            <p className="text-xs text-muted-foreground">
              Against: <span className="text-foreground">{probeResult.narrativeTitle}</span>
              {' · '}
              threshold {brain.min_score} (lab shows scores ≥ 1)
            </p>
            {probeResult.matches.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No scored coins — use Teach below with CAs (e.g. TIGRINO / Tilcayo).
              </p>
            ) : (
              probeResult.matches.map((m) => (
                <div
                  key={m.launchId}
                  className={cn(
                    'rounded-2xl border px-3 py-2.5 text-xs',
                    m.score >= brain.min_score
                      ? 'border-brand/30 bg-brand/10'
                      : 'border-white/8 bg-black/25',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      ${m.symbol}{' '}
                      <span className="font-normal text-muted-foreground">
                        {m.name} · {m.venue}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'tabular-nums font-bold',
                          m.score >= brain.min_score
                            ? 'text-brand'
                            : 'text-muted-foreground',
                        )}
                      >
                        {m.score}
                        {m.score >= brain.min_score ? ' · LINK' : ' · miss'}
                      </span>
                      <button
                        type="button"
                        className="text-[10px] font-bold tracking-wide text-brand uppercase hover:underline"
                        onClick={() => {
                          addTeachCoin({
                            symbol: m.symbol,
                            name: m.name,
                            address: m.address,
                            venue: m.venue,
                          })
                          if (!exLore.trim()) setExLore(probeResult.narrativeTitle)
                          setDraftReady(false)
                          setMessage(`Added $${m.symbol} to Teach.`)
                        }}
                      >
                        + Teach
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {m.reasons.length ? m.reasons.join(' · ') : 'no reasons'}
                  </p>
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>

      {/* Teach */}
      <div className="border-t border-white/8 pt-5">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Teach the matcher
        </h3>
        <p className="mt-1 text-[11px] text-muted-foreground">
          1) Lore · 2) add coin(s) by CA or ticker · 3) note why · 4) Gemini drafts a
          one-line understanding · 5) rewrite if needed · 6) approve & save.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {(['good', 'bad'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => {
                setExLabel(l)
                setDraftReady(false)
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide',
                exLabel === l
                  ? l === 'good'
                    ? 'border-signal/40 bg-signal/15 text-signal'
                    : 'border-risk/40 bg-risk/15 text-risk'
                  : 'border-white/10 text-muted-foreground',
              )}
            >
              {l}
            </button>
          ))}
        </div>

        <label className="mt-3 block">
          <span className="text-xs font-semibold">Lore</span>
          <textarea
            value={exLore}
            onChange={(e) => {
              setExLore(e.target.value)
              setDraftReady(false)
            }}
            placeholder="e.g. New species of wild cat discovered…"
            rows={2}
            className="mt-1 w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 text-sm outline-none focus:border-brand"
          />
        </label>

        <div className="mt-3">
          <span className="text-xs font-semibold">Coins (CA or symbol)</span>
          <div className="mt-1 flex flex-wrap gap-2">
            <input
              value={coinQuery}
              onChange={(e) => setCoinQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onAddCoinFromQuery()
                }
              }}
              placeholder="Paste CA, $TIGRINO, or Tilcayo…"
              className="min-w-[14rem] flex-1 rounded-full border border-white/10 bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
            />
            <button
              type="button"
              className="btn-glass"
              disabled={pending || !coinQuery.trim()}
              onClick={onAddCoinFromQuery}
            >
              Add coin
            </button>
          </div>
          {(options?.coins ?? []).length > 0 ? (
            <label className="mt-2 block">
              <span className="text-[10px] text-muted-foreground">Or pick indexed</span>
              <select
                value=""
                onChange={(e) => {
                  const id = e.target.value
                  const c = options?.coins.find((x) => x.id === id)
                  if (!c) return
                  addTeachCoin({
                    symbol: c.symbol,
                    name: c.name,
                    address: c.address,
                    venue: c.venue,
                  })
                  setDraftReady(false)
                }}
                className="mt-1 w-full rounded-full border border-white/10 bg-surface px-3 py-2 text-sm outline-none focus:border-brand"
              >
                <option value="">— indexed launches —</option>
                {(options?.coins ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    ${c.symbol} · {c.name} · {c.address.slice(0, 6)}…
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {exCoins.length > 0 ? (
            <ul className="mt-2 space-y-1.5">
              {exCoins.map((c) => (
                <li
                  key={(c.address || c.symbol).toLowerCase()}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-brand">${c.symbol}</span>
                    {c.name ? (
                      <span className="text-muted-foreground"> · {c.name}</span>
                    ) : null}
                    {c.address ? (
                      <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground/80">
                        {c.address}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[10px] text-muted-foreground/80">
                        No CA — resolve from index when possible
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase hover:text-risk"
                    onClick={() => {
                      setExCoins((prev) =>
                        prev.filter(
                          (x) =>
                            (x.address || x.symbol).toLowerCase() !==
                            (c.address || c.symbol).toLowerCase(),
                        ),
                      )
                      setDraftReady(false)
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-muted-foreground">
              Add both related mints (e.g. TIGRINO + Tilcayo) for the same lore.
            </p>
          )}
        </div>

        <label className="mt-3 block">
          <span className="text-xs font-semibold">Your notes (why this is a match)</span>
          <textarea
            value={exNote}
            onChange={(e) => {
              setExNote(e.target.value)
              setDraftReady(false)
            }}
            placeholder="e.g. references Leopardus tilcayo / the newly discovered wild cat species"
            rows={2}
            className="mt-1 w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 text-sm outline-none focus:border-brand"
          />
        </label>

        <button
          type="button"
          className="btn-glass mt-3"
          disabled={pending || !canDraft}
          onClick={onDraft}
        >
          {pending ? 'Drafting…' : 'Draft understanding with Gemini'}
        </button>

        {draftReady || understanding ? (
          <div className="mt-4 space-y-3 rounded-2xl border border-brand/25 bg-brand/5 px-4 py-3">
            <label className="block">
              <span className="text-xs font-semibold text-foreground">
                Understanding line (edit before save)
              </span>
              <textarea
                value={understanding}
                onChange={(e) => setUnderstanding(e.target.value)}
                rows={2}
                className="mt-1 w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 text-sm outline-none focus:border-brand"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-foreground">
                Directives to append to brief
              </span>
              <textarea
                value={directivesText}
                onChange={(e) => setDirectivesText(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-2xl border border-white/10 bg-black/40 px-4 py-3 font-mono text-[11px] outline-none focus:border-brand"
                placeholder={'ALIAS leopardus tilcayo => TIGRINO\nALIAS wild cat => TILCAYO'}
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={appendDirectives}
                onChange={(e) => setAppendDirectives(e.target.checked)}
                className="rounded border-white/20"
              />
              Append directives into Match brief on save
            </label>
            <button
              type="button"
              className="btn-amber"
              disabled={pending || !canSave}
              onClick={onApproveSave}
            >
              {pending ? 'Saving…' : 'Approve & save training'}
            </button>
          </div>
        ) : null}

        {brain.examples.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {brain.examples.slice(0, 20).map((ex) => (
              <li
                key={ex.id}
                className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-white/8 bg-black/25 px-3 py-2 text-xs"
              >
                <div>
                  <span
                    className={cn(
                      'font-bold uppercase',
                      ex.label === 'good' ? 'text-signal' : 'text-risk',
                    )}
                  >
                    {ex.label}
                  </span>{' '}
                  <span className="font-semibold text-brand">${ex.coin_symbol}</span>
                  {ex.coin_name ? (
                    <span className="text-muted-foreground"> · {ex.coin_name}</span>
                  ) : null}
                  {ex.understanding ? (
                    <p className="mt-1 text-foreground">{ex.understanding}</p>
                  ) : null}
                  <p className="mt-1 line-clamp-2 text-muted-foreground">{ex.lore_text}</p>
                  {ex.coin_address ? (
                    <p className="mt-0.5 break-all font-mono text-[10px] text-muted-foreground/70">
                      {ex.coin_address}
                    </p>
                  ) : null}
                  {ex.note ? (
                    <p className="mt-0.5 text-[10px] text-muted-foreground/80">{ex.note}</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="text-[10px] font-bold tracking-wide text-muted-foreground uppercase hover:text-risk"
                  onClick={() =>
                    start(async () => {
                      await delExample({ data: { id: ex.id } })
                      setBrain(await getBrain())
                    })
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">No examples yet.</p>
        )}
      </div>

      {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
    </section>
  )
}
