import type { Launch, MatchBrain, MatchExample } from '#/data/types'
import { xTarget } from '#/modules/chain/tokenLore'
import { rankCoinStories, STORY_MATCH_THRESHOLD } from '#/modules/index/narrativeRank'
import { isDemoLaunch } from '#/modules/index/demoLaunch'
import {
  directivesFromRules,
  parseMatchDirectives,
  type MatchDirective,
} from '#/modules/index/matchBrief'
import type { MatchRule } from '#/data/types'

/**
 * Tickers that are ordinary words. "see", "cat", "home", and "king"
 * show up in headlines that are not about those mints.
 * A coin still matches when its own story is the same situation, or its full
 * name is in the post.
 */
const COMMON_TICKER = new Set([
  'see',
  'cat',
  'home',
  'king',
  'rich',
  'wow',
  'hal',
  'man',
  'new',
  'top',
  'god',
  'dog',
  'boy',
  'girl',
  'real',
  'good',
  'best',
  'live',
  'post',
  'news',
  'game',
  'play',
  'love',
  'life',
  'time',
  'year',
  'day',
  'way',
  'one',
  'big',
  'hot',
  'old',
  'red',
  'run',
  'win',
  'fun',
  'the',
  'and',
  'for',
  'you',
  'are',
  'was',
  'has',
  'not',
  'but',
  'all',
  'can',
  'who',
  'how',
  'why',
  'any',
  'let',
  'out',
  'our',
  'https',
  'http',
  'www',
  'com',
  'soon',
  'baby',
])

/** Too common to count as a match signal. */
const STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'viral',
  'meme',
  'coin',
  'token',
  'pump',
  'fun',
  'just',
  'like',
  'about',
  'into',
  'over',
  'have',
  'been',
  'will',
  'your',
  'what',
  'when',
  'cute',
  'funny',
  'going',
  'again',
  'people',
  'would',
  'clear',
  'named',
  'lore',
  'trend',
  'breaking',
  'news',
  'phrase',
  'forming',
  'across',
  'coinable',
  'hook',
  'trenchers',
  'opportunity',
  'obvious',
  'other',
  'same',
  'next',
  'whether',
  'ask',
  'soft',
  'power',
  'language',
  'culture',
  'live',
  'launch',
  'launched',
  'early',
])

function normalize(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s$]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\$/, ''))
    .filter((t) => t.length > 2 && !STOP.has(t))
}

function hasWholeWord(haystack: string, word: string): boolean {
  if (!word || word.length < 3) return false
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // A hyphen is part of the word, so "mid" does not match "mid-flight"
  // and a ticker is not pulled out of the middle of a longer token.
  return new RegExp(`(?:^|[^a-z0-9$-])\\$?${escaped}(?=$|[^a-z0-9-])`, 'i').test(
    haystack,
  )
}

function postNamesCoin(launch: Launch, postText: string): boolean {
  const sym = normalize(launch.symbol)
  const name = launch.name.trim()
  if (
    sym.length >= 3 &&
    !COMMON_TICKER.has(sym) &&
    hasWholeWord(postText, launch.symbol)
  ) {
    return true
  }
  const nameNorm = normalize(name)
  return (
    name.length >= 4 &&
    !COMMON_TICKER.has(nameNorm) &&
    hasWholeWord(postText, name)
  )
}

/** The coin's own post clears the cosine floor against this story. */
function coinStoryRelates(cosine?: number): boolean {
  return cosine != null && cosine >= STORY_MATCH_THRESHOLD
}

const PHRASE_STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'have',
  'been',
  'news',
  'coin',
  'token',
  'meme',
  'just',
  'into',
  'over',
  'after',
  'about',
  'viral',
  'crypto',
])

export type LinkedStatus = {
  url: string
  text: string
  id: string
  occurredAt: string | null
  engagement: number | null
}

/** The X post this coin links, when the link is a status rather than an account. */
export function linkedStatus(launch: Launch): LinkedStatus | null {
  for (const social of launch.socials ?? []) {
    const target = xTarget(social.url)
    const text = social.text?.trim() ?? ''
    if (target?.kind !== 'status' || !text) continue
    return {
      url: social.url,
      text,
      id: target.id,
      occurredAt: social.occurred_at ?? null,
      engagement:
        social.engagement != null && Number.isFinite(social.engagement)
          ? social.engagement
          : null,
    }
  }
  return null
}

function phraseWords(phrase?: string | null): string[] {
  return (phrase ?? '')
    .replace(/^\$/, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !PHRASE_STOP.has(word))
    .slice(0, 4)
}

function textHasWords(text: string, words: string[]): boolean {
  // One word is a name, not a situation. "Anthropic" is true of many stories.
  if (words.length < 2) return false
  const hay = text.toLowerCase()
  return words.every((word) =>
    new RegExp(`(?:^|[^a-z0-9])${word}(?:[^a-z0-9]|$)`).test(hay),
  )
}

/**
 * A linked X post that states this story.
 * A profile bio does not count. A shared name does not count.
 * The post has to carry at least two situation words from the title, hook, or entity.
 */
export function statusNamesNarrative(
  launch: Launch,
  input: NarrativeMatchInput,
): boolean {
  const status = linkedStatus(launch)
  if (!status) return false
  if (textHasWords(status.text, phraseWords(input.title))) return true
  if (textHasWords(status.text, phraseWords(input.coinHook))) return true
  return (input.entities ?? []).some((entity) =>
    textHasWords(status.text, phraseWords(entity)),
  )
}

function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0
  const A = new Set(a)
  const B = new Set(b)
  let inter = 0
  for (const x of A) if (B.has(x)) inter += 1
  const union = A.size + B.size - inter
  return union === 0 ? 0 : inter / union
}

export type NarrativeMatchInput = {
  title: string
  thesis?: string | null
  coinHook?: string | null
  entities?: string[]
  bodies?: string[]
}

export type LaunchMatch = {
  launch: Launch
  score: number
  reasons: string[]
}

export type MatchContext = {
  prompt?: string
  examples?: MatchExample[]
  rules?: MatchRule[]
  minScore?: number
  useGemini?: boolean
  directives?: MatchDirective[]
}

let cachedBrain: MatchContext | null = null

/** Inject Settings match brain into subsequent match calls (cron / refresh). */
export function setMatchContext(ctx: MatchContext | null) {
  cachedBrain = ctx
}

export function getMatchContext(): MatchContext {
  return cachedBrain ?? {}
}

export function contextFromBrain(brain: MatchBrain): MatchContext {
  const fromRules = directivesFromRules(brain.rules ?? [])
  const fromPrompt = parseMatchDirectives(brain.prompt)
  return {
    prompt: brain.prompt,
    examples: brain.examples,
    rules: brain.rules ?? [],
    minScore: brain.min_score,
    useGemini: brain.use_gemini,
    directives: [...fromRules, ...fromPrompt],
  }
}

/**
 * Score how well a launch fits a narrative.
 * Applies Settings brief directives + learned good/bad examples.
 */
export function scoreLaunchAgainstNarrative(
  launch: Launch,
  input: NarrativeMatchInput,
  ctx: MatchContext = getMatchContext(),
  storyCosine?: number,
): LaunchMatch {
  const reasons: string[] = []
  let score = 0

  const hook = (input.coinHook ?? '').replace(/^\$/, '').trim()
  const hookNorm = normalize(hook)
  const sym = normalize(launch.symbol)
  const name = normalize(launch.name)
  const nameToks = tokens(launch.name)
  const hookToks = tokens(hook)
  const directives = ctx.directives ?? parseMatchDirectives(ctx.prompt ?? '')

  // Thesis is a generated blurb ("trenchers see this next"). Matching on it
  // glued $SEE to every story. The post is the title, the hook, and the bodies.
  const postText = [input.title, hook, ...(input.bodies ?? [])]
    .filter((part) => part.trim().length > 0)
    .join('\n')
  const corpus = postText.toLowerCase()
  const loreToks = tokens(postText)

  const entityNorms = (input.entities ?? [])
    .map((e) => e.trim())
    .filter((e) => {
      if (e.length < 3) return false
      if (/^\$?[A-Z0-9]{2,12}$/.test(e)) return true
      if (/^[A-Z]/.test(e) && e.length >= 4) return true
      if (e.startsWith('#')) return true
      return false
    })
    .map(normalize)
    .filter((e) => e.length >= 3 && !STOP.has(e))

  // Directives from editable prompt
  for (const d of directives) {
    if (d.kind === 'alias') {
      const fromNorm = normalize(d.from)
      const addrHit =
        !!d.address &&
        d.address.toLowerCase() === launch.address.toLowerCase()
      if (
        fromNorm.length >= 3 &&
        (addrHit ||
          normalize(launch.symbol) === normalize(d.toSymbol) ||
          normalize(launch.name) === normalize(d.toSymbol)) &&
        (corpus.includes(d.from.toLowerCase()) ||
          hookNorm.includes(fromNorm) ||
          hasWholeWord(corpus, d.from))
      ) {
        score += 28
        reasons.push(`ALIAS ${d.from} => $${launch.symbol}`)
      }
    }
    if (d.kind === 'boost' && hasWholeWord(corpus, d.phrase)) {
      // Soft lore cue only — does not alone clear threshold
      score += 4
      reasons.push(`BOOST ${d.phrase}`)
    }
    if (d.kind === 'block') {
      const addr = d.address?.toLowerCase() ?? ''
      const hit =
        (!!d.symbol && normalize(d.symbol) === sym) ||
        (!!addr && addr === launch.address.toLowerCase())
      if (hit) {
        const tickerInLore = hasWholeWord(corpus, launch.symbol)
        const caInLore = !!addr && corpus.includes(addr)
        if (!tickerInLore && !caInLore) {
          return {
            launch,
            score: 0,
            reasons: [
              `BLOCK ${addr ? `${addr.slice(0, 8)}…` : `$${d.symbol}`} — mint/ticker not in lore`,
            ],
          }
        }
      }
    }
  }

  if (sym.length >= 3 && !COMMON_TICKER.has(sym)) {
    const tickerEntity = entityNorms.includes(sym)
    const tickerText = hasWholeWord(postText, launch.symbol)
    if (tickerEntity || tickerText) {
      score += 24
      reasons.push(`ticker $${launch.symbol}`)
    }
  }

  if (hookNorm.length >= 3) {
    if (hookNorm === name || hookNorm === sym) {
      score += 26
      reasons.push(`coin hook equals ${launch.symbol}`)
    } else if (hookToks.length >= 2 && nameToks.length >= 1) {
      const overlap = hookToks.filter((t) => nameToks.includes(t) && t.length >= 4)
      if (overlap.length >= 2) {
        score += 18
        reasons.push(`hook tokens: ${overlap.slice(0, 3).join(',')}`)
      } else if (overlap.length === 1 && overlap[0]!.length >= 6) {
        score += 14
        reasons.push(`strong hook token: ${overlap[0]}`)
      }
    }
  }

  if (name.length >= 4 && hasWholeWord(postText, launch.name)) {
    score += 20
    reasons.push(`name in narrative text`)
  }

  if (name.length >= 4 && entityNorms.includes(name)) {
    score += 16
    reasons.push(`entity equals name`)
  }
  if (sym.length >= 3 && !COMMON_TICKER.has(sym) && entityNorms.includes(sym)) {
    score += 16
    reasons.push(`entity equals ticker`)
  }

  // Learned examples from Settings feed
  for (const ex of ctx.examples ?? []) {
    const exSym = normalize(ex.coin_symbol)
    const addrHit =
      !!ex.coin_address &&
      ex.coin_address.toLowerCase() === launch.address.toLowerCase()
    if (!addrHit && exSym !== sym && normalize(ex.coin_name) !== name) continue
    const teachCorpus = [ex.lore_text, ex.understanding ?? '', ex.note ?? ''].join(
      ' ',
    )
    const sim = jaccard(loreToks, tokens(teachCorpus))
    if (ex.label === 'bad' && (sim >= 0.2 || addrHit)) {
      score -= 32
      reasons.push(`learned BAD (${Math.round(sim * 100)}% lore overlap)`)
    }
    if (ex.label === 'good' && (sim >= 0.25 || addrHit)) {
      score += addrHit && sim < 0.25 ? 18 : 14
      reasons.push(
        ex.understanding
          ? `learned: ${ex.understanding.slice(0, 72)}`
          : `learned GOOD (${Math.round(sim * 100)}% lore overlap)`,
      )
    }
  }

  const described = (launch.description ?? '').trim()
  const named = postNamesCoin(launch, postText)
  const statusHit = statusNamesNarrative(launch, input)
  const storyRelates = described ? coinStoryRelates(storyCosine) : false
  if (
    described &&
    storyCosine != null &&
    storyCosine < STORY_MATCH_THRESHOLD
  ) {
    return {
      launch,
      score: 0,
      reasons: [`coin story ${storyCosine.toFixed(2)} is below ${STORY_MATCH_THRESHOLD}`],
    }
  }
  if (described && storyCosine == null && !named && !statusHit) {
    return {
      launch,
      score: 0,
      reasons: ['coin story has no similarity score'],
    }
  }
  if (statusHit) {
    score += 30
    reasons.push('x post names this story')
  }
  if (storyRelates && storyCosine != null) {
    score += 22
    reasons.push(`coin story matches the post (${storyCosine.toFixed(2)})`)
  } else if (
    !named &&
    !statusHit &&
    !reasons.some(
      (reason) =>
        reason.startsWith('ALIAS ') ||
        (reason.startsWith('coin hook equals') && !COMMON_TICKER.has(sym)) ||
        reason.startsWith('entity equals name'),
    )
  ) {
    return {
      launch,
      score: 0,
      reasons: ['post does not name this coin'],
    }
  }

  if (launch.lifecycle_stage === 'dust') {
    score = Math.max(0, score - 6)
    reasons.push('dust')
  }

  if (isDemoLaunch(launch)) {
    score = Math.max(0, score - 8)
    reasons.push('demo')
  }

  return { launch, score: Math.max(0, score), reasons }
}

export function matchLaunchesToEntities(
  entities: string[],
  title: string,
  launches: Launch[],
  coinHook?: string | null,
  extra?: { thesis?: string | null; bodies?: string[] },
): Launch[] {
  return matchLaunchesToNarrative(launches, {
    title,
    thesis: extra?.thesis,
    coinHook,
    entities,
    bodies: extra?.bodies,
  }).map((m) => m.launch)
}

export function matchLaunchesToNarrative(
  launches: Launch[],
  input: NarrativeMatchInput,
  opts?: {
    minScore?: number
    limit?: number
    liveOnly?: boolean
    ctx?: MatchContext
    storyCosines?: Map<string, number>
  },
): LaunchMatch[] {
  const ctx = opts?.ctx ?? getMatchContext()
  const minScore = opts?.minScore ?? ctx.minScore ?? 18
  const limit = opts?.limit ?? 3
  const liveOnly =
    opts?.liveOnly ?? launches.some((l) => !isDemoLaunch(l))

  const pool = liveOnly ? launches.filter((l) => !isDemoLaunch(l)) : launches

  const scored = pool
    .map((l) => {
      const cosine = opts?.storyCosines?.get(l.address.toLowerCase())
      return scoreLaunchAgainstNarrative(l, input, ctx, cosine)
    })
    .filter((x) => x.score >= minScore)
    .sort((a, b) => b.score - a.score)

  const seen = new Set<string>()
  const out: LaunchMatch[] = []
  for (const m of scored) {
    const key = `${m.launch.venue}:${m.launch.address.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(m)
    if (out.length >= limit) break
  }
  return out
}

/**
 * Human-verified positive rules can lock a match without Gemini.
 * Phrase appears in the post, or post↔phrase cosine clears the floor.
 */
async function adminRuleForceMatches(
  launches: Launch[],
  postText: string,
  rules: MatchRule[],
): Promise<LaunchMatch[]> {
  const positives = rules.filter(
    (rule) => rule.active && rule.kind === 'positive' && rule.phrase.trim(),
  )
  if (!positives.length) return []

  let postVec: number[] | null = null
  try {
    const { textHash, cosineSimilarity } = await import(
      '#/modules/index/narrativeRank'
    )
    const { getGeminiKey, geminiEmbedBatch, EMBED_MODEL } = await import(
      '#/modules/index/gemini'
    )
    const { dbAllInChunks, getDb } = await import('#/data/db')
    const db = await getDb()
    if (db && getGeminiKey()) {
      const postHash = await textHash(postText)
      const hashes = [
        postHash,
        ...positives.map((r) => r.phrase_hash).filter((h): h is string => !!h),
      ]
      const cached = await dbAllInChunks<{
        text_hash: string
        vector_json: string
      }>(
        db,
        (inSql) =>
          `SELECT text_hash, vector_json FROM text_embeddings
           WHERE text_hash IN ${inSql} AND model = ?`,
        [...new Set(hashes)],
        [EMBED_MODEL],
      )
      const vectors = new Map<string, number[]>()
      for (const row of cached) {
        try {
          const parsed = JSON.parse(String(row.vector_json)) as number[]
          if (Array.isArray(parsed) && parsed.length > 8) {
            vectors.set(String(row.text_hash), parsed)
          }
        } catch {
          /* ignore bad vector */
        }
      }
      postVec = vectors.get(postHash) ?? null
      if (!postVec) {
        const [vector] = await geminiEmbedBatch([postText])
        if (vector?.length) postVec = vector
      }
      const out: LaunchMatch[] = []
      for (const rule of positives) {
        const phraseHit =
          hasWholeWord(postText, rule.phrase) ||
          postText.toLowerCase().includes(rule.phrase.toLowerCase())
        let vectorHit = false
        if (postVec && rule.phrase_hash) {
          const phraseVec = vectors.get(rule.phrase_hash)
          if (phraseVec) {
            vectorHit =
              cosineSimilarity(postVec, phraseVec) >= STORY_MATCH_THRESHOLD
          }
        }
        if (!phraseHit && !vectorHit) continue
        const sym = normalize(rule.coin_symbol)
        const addr = rule.coin_address?.toLowerCase() ?? ''
        const launch = launches.find(
          (l) =>
            (sym && normalize(l.symbol) === sym) ||
            (addr && l.address.toLowerCase() === addr),
        )
        if (!launch) continue
        out.push({
          launch,
          score: 92,
          reasons: [
            vectorHit
              ? `admin positive lock (${rule.phrase})`
              : `admin positive phrase (${rule.phrase})`,
          ],
        })
      }
      return out
    }
  } catch {
    /* fall through to phrase-only */
  }

  const out: LaunchMatch[] = []
  for (const rule of positives) {
    const phraseHit =
      hasWholeWord(postText, rule.phrase) ||
      postText.toLowerCase().includes(rule.phrase.toLowerCase())
    if (!phraseHit) continue
    const sym = normalize(rule.coin_symbol)
    const addr = rule.coin_address?.toLowerCase() ?? ''
    const launch = launches.find(
      (l) =>
        (sym && normalize(l.symbol) === sym) ||
        (addr && l.address.toLowerCase() === addr),
    )
    if (!launch) continue
    out.push({
      launch,
      score: 92,
      reasons: [`admin positive phrase (${rule.phrase})`],
    })
  }
  return out
}

/**
 * Two steps. Cosine (or an exact name/ticker in the post) decides who may match.
 * Gemini only confirms that short list. It cannot add a coin the first step dropped.
 */
export async function matchLaunchesToNarrativeSmart(
  launches: Launch[],
  input: NarrativeMatchInput,
  opts?: {
    minScore?: number
    limit?: number
    liveOnly?: boolean
    ctx?: MatchContext
    useGemini?: boolean
  },
): Promise<LaunchMatch[]> {
  const { getGeminiKey, geminiPickMatches } = await import('#/modules/index/gemini')
  const ctx = opts?.ctx ?? getMatchContext()
  const minScore = opts?.minScore ?? ctx.minScore ?? 18
  const limit = opts?.limit ?? 3
  const wantGemini =
    (opts?.useGemini ?? ctx.useGemini ?? true) && Boolean(getGeminiKey())

  const summary = [input.title, input.coinHook ?? '', ...(input.bodies ?? [])]
    .filter((part) => part.trim().length > 0)
    .join('\n')
  const ranked = await rankCoinStories(summary, launches)
  const storyCosines = new Map(ranked.map((row) => [row.address, row.cosine]))

  const rulesStrict = matchLaunchesToNarrative(launches, input, {
    ...opts,
    ctx,
    minScore,
    limit,
    storyCosines,
  })

  const postText = [input.title, input.coinHook ?? '', ...(input.bodies ?? [])]
    .filter((part) => part.trim().length > 0)
    .join('\n')
  const liveOnly =
    opts?.liveOnly ?? launches.some((l) => !isDemoLaunch(l))
  const pool = liveOnly ? launches.filter((l) => !isDemoLaunch(l)) : launches
  const verified = pool.filter((launch) => {
    const cosine = storyCosines.get(launch.address.toLowerCase())
    return (
      coinStoryRelates(cosine) ||
      (cosine == null &&
        (postNamesCoin(launch, postText) || statusNamesNarrative(launch, input)))
    )
  })
  if (!verified.length) return []

  const rulesOnVerified = rulesStrict.filter((match) =>
    verified.some(
      (launch) => launch.address.toLowerCase() === match.launch.address.toLowerCase(),
    ),
  )
  if (!wantGemini) return rulesOnVerified

  const { formatRulesForPrompt } = await import('#/modules/index/matchBrief')
  const locked = await adminRuleForceMatches(
    verified,
    postText,
    ctx.rules ?? [],
  )
  if (locked.length) {
    return locked.slice(0, limit)
  }

  try {
    const picks = await geminiPickMatches({
      brief: ctx.prompt ?? '',
      rulesBlock: formatRulesForPrompt(ctx.rules ?? []),
      loreTitle: input.title,
      loreThesis: input.thesis ?? '',
      coinHook: input.coinHook ?? null,
      examples: (ctx.examples ?? []).map((e) => ({
        label: e.label,
        lore_text: e.lore_text,
        coin_symbol: e.coin_symbol,
        coin_name: e.coin_name,
        note: e.note,
        understanding: e.understanding,
      })),
      candidates: verified.slice(0, 12).map((l) => ({
        address: l.address,
        symbol: l.symbol,
        name: l.name,
        venue: l.venue,
        story: linkedStatus(l)?.text ?? l.description,
        storyFrom: linkedStatus(l) ? 'status' : l.description ? 'profile' : null,
        cosine: storyCosines.get(l.address.toLowerCase()) ?? null,
      })),
    })

    const byAddr = new Map(verified.map((l) => [l.address.toLowerCase(), l]))
    const named = new Set(
      verified
        .filter(
          (launch) =>
            postNamesCoin(launch, postText) || statusNamesNarrative(launch, input),
        )
        .map((launch) => launch.address.toLowerCase()),
    )
    const geminiMatches: LaunchMatch[] = []
    for (const p of picks) {
      const launch = byAddr.get(p.address.toLowerCase())
      if (!launch) continue
      if (p.score < Math.max(60, minScore)) continue
      geminiMatches.push({
        launch,
        score: p.score,
        reasons: [p.reason],
      })
    }

    const merged = new Map<string, LaunchMatch>()
    for (const m of rulesOnVerified) {
      if (!named.has(m.launch.address.toLowerCase())) continue
      merged.set(m.launch.address.toLowerCase(), m)
    }
    for (const m of geminiMatches) {
      const key = m.launch.address.toLowerCase()
      const prev = merged.get(key)
      if (!prev || m.score > prev.score) {
        merged.set(key, {
          launch: m.launch,
          score: m.score,
          reasons: prev
            ? [...new Set([...prev.reasons, ...m.reasons])]
            : m.reasons,
        })
      } else {
        prev.reasons = [...new Set([...prev.reasons, ...m.reasons])]
      }
    }

    return [...merged.values()]
      .filter((m) => m.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  } catch {
    return rulesOnVerified
  }
}

export function matchLaunchToNarratives(
  launch: Launch,
  narratives: Array<NarrativeMatchInput & { id: string }>,
  opts?: { minScore?: number; ctx?: MatchContext },
): Array<{ narrativeId: string; score: number; reasons: string[] }> {
  const ctx = opts?.ctx ?? getMatchContext()
  const minScore = opts?.minScore ?? ctx.minScore ?? 18
  return narratives
    .map((n) => {
      const m = scoreLaunchAgainstNarrative(launch, n, ctx)
      return { narrativeId: n.id, score: m.score, reasons: m.reasons }
    })
    .filter((x) => x.score >= minScore)
    .sort((a, b) => b.score - a.score)
}

export function liveSaturation(launches: Launch[]): number {
  const live = launches.filter(
    (l) => l.lifecycle_stage !== 'dust' && !isDemoLaunch(l),
  )
  if (live.length === 0) return 0
  return Math.min(100, live.length * 28)
}
