import type { Launch, MatchBrain, MatchExample } from '#/data/types'
import { xTarget } from '#/modules/chain/tokenLore'
import {
  cosineSimilarity,
  launchHasTokenNarrative,
  narrativeEmbedText,
  rankCoinStories,
  STORY_MATCH_MARGIN,
  STORY_MATCH_THRESHOLD,
  textHash,
  tokenNarrativeText,
} from '#/modules/index/narrativeRank'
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
  'viral',
  'meme',
  'memes',
  'coin',
  'coins',
  'token',
  'pump',
  'pons',
  'solana',
  'sol',
  'crypto',
  'culture',
  'breaking',
  'market',
  'world',
  'money',
  'moon',
  'bull',
  'bear',
  'pepe',
  'doge',
  'shib',
  'agent',
  'bot',
  'tech',
  'video',
  'tiktok',
  'reddit',
  'youtube',
  'tweet',
  'story',
  'trend',
  'trending',
  'first',
  'last',
  'next',
  'more',
  'most',
  'free',
  'high',
  'open',
  'true',
  'real',
  'pumpfun',
  'job',
  'jobs',
  'work',
  'apple',
  'trump',
  'musk',
  'elon',
  'elonmusk',
  'meta',
  'google',
  'china',
  'russia',
  'america',
  'usa',
  'ban',
  'block',
  'risk',
  'amid',
  'ahead',
  'never',
  'fight',
  'meat',
  'bubble',
  'data',
  'want',
  'build',
  'watch',
  'human',
  'robot',
  'official',
  'after',
  'before',
  'ram',
  'john',
  'laura',
  'nest',
  'case',
  'labs',
  'lab',
  'gold',
  'omen',
  'duels',
  'miners',
  'miner',
  'star',
  'mars',
  'space',
  'ai',
  'otc',
  'utc',
  'atm',
  'inu',
  'fee',
  'fees',
  'receipts',
  'lucky',
  'orbit',
  'ily',
  'gm',
  'uk',
  'ci',
  'xi',
  'rm',
  'cz',
  'ccz',
  'fi',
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

export function postNamesCoin(launch: Launch, postText: string): boolean {
  const sym = normalize(launch.symbol)
  const name = launch.name.trim()
  if (
    sym.length >= 3 &&
    !COMMON_TICKER.has(sym) &&
    !STOP.has(sym) &&
    hasWholeWord(postText, launch.symbol)
  ) {
    return true
  }
  const nameNorm = normalize(name)
  const nameWordCount = tokens(name).length
  if (launchHasTokenNarrative(launch) && nameWordCount < 2) {
    return false
  }
  return (
    name.length >= 4 &&
    !COMMON_TICKER.has(nameNorm) &&
    !STOP.has(nameNorm) &&
    nameWordCount >= 1 &&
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
    .filter(
      (word) =>
        word.length >= 4 &&
        !PHRASE_STOP.has(word) &&
        !STOP.has(word) &&
        !COMMON_TICKER.has(word),
    )
    .slice(0, 5)
}

function textHasWords(text: string, words: string[]): boolean {
  if (words.length < 3) return false
  const hay = text.toLowerCase()
  return words.every((word) =>
    new RegExp(`(?:^|[^a-z0-9])${word}(?:[^a-z0-9]|$)`).test(hay),
  )
}

/**
 * Verify that the coin's X/social story text itself talks about the same specific
 * subject as the narrative — not just sharing the coin's single-word ticker/name
 * (e.g. $APPLE on Apple Inc. news, or $JOB on employment news).
 */
export function storyTextSharesSubject(
  launch: Launch,
  input: NarrativeMatchInput,
): boolean {
  if (statusNamesNarrative(launch, input)) return true
  const story = tokenNarrativeText(launch)
  if (!story) return false

  const symNorm = normalize(launch.symbol)
  const storyWords = new Set(
    tokens(story).filter((w) => w.length >= 4 && w !== symNorm),
  )
  if (storyWords.size < 2) return false

  const narrativeSource = [
    input.title,
    input.coinHook ?? '',
    ...(input.entities ?? []),
    ...(input.bodies ?? []).slice(0, 3),
  ].join(' ')
  const narrativeWords = new Set(
    tokens(narrativeSource).filter((w) => w.length >= 4 && w !== symNorm),
  )

  let shared = 0
  for (const w of narrativeWords) {
    if (storyWords.has(w)) {
      shared += 1
      if (shared >= 2) return true
    }
  }
  return false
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
  return false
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
  exampleGoodReason?: string,
): LaunchMatch {
  const reasons: string[] = []
  let score = 0

  const hook = (input.coinHook ?? '').replace(/^\$/, '').trim()
  const hookNorm = normalize(hook)
  const sym = normalize(launch.symbol)
  const name = normalize(launch.name)
  const nameToks = tokens(launch.name)
  const hookToks = tokens(hook)
  const described = launchHasTokenNarrative(launch)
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
      if (!hit) continue
      const phrase = d.phrase?.trim() ?? ''
      if (phrase.length >= 3) {
        const phraseHit =
          hasWholeWord(corpus, phrase) ||
          corpus.includes(phrase.toLowerCase())
        if (phraseHit) {
          return {
            launch,
            score: 0,
            reasons: [
              `BLOCK lore "${phrase.slice(0, 48)}" → $${launch.symbol}`,
            ],
          }
        }
        continue
      }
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
      const overlap = hookToks.filter(
        (t) => nameToks.includes(t) && t.length >= 4 && !COMMON_TICKER.has(t),
      )
      if (overlap.length >= 2) {
        score += 18
        reasons.push(`hook tokens: ${overlap.slice(0, 3).join(',')}`)
      } else if (!described && overlap.length === 1 && overlap[0]!.length >= 6) {
        score += 14
        reasons.push(`strong hook token: ${overlap[0]}`)
      }
    }
  }

  if (
    name.length >= 4 &&
    !COMMON_TICKER.has(name) &&
    !STOP.has(name) &&
    (!described || nameToks.length >= 2) &&
    hasWholeWord(postText, launch.name)
  ) {
    score += 20
    reasons.push(`name in narrative text`)
  }

  if (
    name.length >= 4 &&
    !COMMON_TICKER.has(name) &&
    !STOP.has(name) &&
    (!described || nameToks.length >= 2) &&
    entityNorms.includes(name)
  ) {
    score += 16
    reasons.push(`entity equals name`)
  }
  if (sym.length >= 3 && !COMMON_TICKER.has(sym) && entityNorms.includes(sym)) {
    score += 16
    reasons.push(`entity equals ticker`)
  }

  // Learned examples — lore overlap / vector similarity only (no CA-global ±score).
  let matchedGoodExample = false
  if (exampleGoodReason) {
    score += 18
    reasons.push(exampleGoodReason)
    matchedGoodExample = true
  }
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
    if (ex.label === 'bad' && sim >= 0.2) {
      score -= 32
      reasons.push(`learned BAD (${Math.round(sim * 100)}% lore overlap)`)
    }
    if (ex.label === 'good' && !matchedGoodExample && sim >= 0.25) {
      score += 14
      reasons.push(
        ex.understanding
          ? `learned: ${ex.understanding.slice(0, 72)}`
          : `learned GOOD (${Math.round(sim * 100)}% lore overlap)`,
      )
      matchedGoodExample = true
    }
  }

  const named = postNamesCoin(launch, postText)
  const statusHit = statusNamesNarrative(launch, input)
  const hasAliasHit = reasons.some((reason) => reason.startsWith('ALIAS '))
  const storyRelates = described ? coinStoryRelates(storyCosine) : false

  if (
    described &&
    !hasAliasHit &&
    storyCosine != null &&
    storyCosine < STORY_MATCH_THRESHOLD
  ) {
    return {
      launch,
      score: 0,
      reasons: [`coin story ${storyCosine.toFixed(2)} is below ${STORY_MATCH_THRESHOLD}`],
    }
  }
  if (described && !hasAliasHit && storyCosine == null && !statusHit) {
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
  const hasSubjectOverlap = score > 0 || statusHit || hasAliasHit
  if (storyRelates && storyCosine != null) {
    score += hasSubjectOverlap ? 22 : 12
    reasons.push(`coin story matches the post (${storyCosine.toFixed(2)})`)
  } else if (
    !named &&
    !statusHit &&
    !reasons.some(
      (reason) =>
        reason.startsWith('ALIAS ') ||
        (reason.startsWith('coin hook equals') && !COMMON_TICKER.has(sym) && !STOP.has(sym)) ||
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
    exampleGoodReasons?: Map<string, string>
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
      const addr = l.address.toLowerCase()
      const cosine = opts?.storyCosines?.get(addr)
      const goodReason = opts?.exampleGoodReasons?.get(addr)
      return scoreLaunchAgainstNarrative(l, input, ctx, cosine, goodReason)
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

function positiveRuleHitsLaunch(
  launch: Launch,
  postText: string,
  rules: MatchRule[],
): boolean {
  const sym = normalize(launch.symbol)
  const addr = launch.address.toLowerCase()
  for (const rule of rules) {
    if (!rule.active || rule.kind !== 'positive' || !rule.phrase.trim()) continue
    const ruleSym = normalize(rule.coin_symbol)
    const ruleAddr = rule.coin_address?.toLowerCase() ?? ''
    const coinHit =
      (!!ruleSym && ruleSym === sym) || (!!ruleAddr && ruleAddr === addr)
    if (!coinHit) continue
    if (
      hasWholeWord(postText, rule.phrase) ||
      postText.toLowerCase().includes(rule.phrase.toLowerCase())
    ) {
      return true
    }
  }
  return false
}

/** Negative rules with phrase embeds: reject when post≈phrase and coin matches. */
async function negativeVectorRejects(
  launches: Launch[],
  postText: string,
  rules: MatchRule[],
): Promise<Set<string>> {
  const rejected = new Set<string>()
  const negatives = rules.filter(
    (rule) =>
      rule.active &&
      rule.kind === 'negative' &&
      rule.phrase.trim().length >= 3 &&
      rule.phrase_hash &&
      (rule.coin_symbol.trim() || rule.coin_address),
  )
  if (!negatives.length || !postText.trim()) return rejected

  try {
    const { getGeminiKey, geminiEmbedBatch, EMBED_MODEL } = await import(
      '#/modules/index/gemini'
    )
    const { dbAllInChunks, getDb } = await import('#/data/db')
    const db = await getDb()
    if (!db || !getGeminiKey()) return rejected

    const postHash = await textHash(postText)
    const hashes = [
      postHash,
      ...negatives.map((r) => r.phrase_hash).filter((h): h is string => !!h),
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
        /* ignore */
      }
    }
    let postVec = vectors.get(postHash) ?? null
    if (!postVec) {
      const [vector] = await geminiEmbedBatch([postText])
      if (vector?.length) postVec = vector
    }
    if (!postVec) return rejected

    for (const rule of negatives) {
      const phraseVec = rule.phrase_hash
        ? vectors.get(rule.phrase_hash)
        : undefined
      if (!phraseVec) continue
      if (cosineSimilarity(postVec, phraseVec) < STORY_MATCH_THRESHOLD) continue
      const ruleSym = normalize(rule.coin_symbol)
      const ruleAddr = rule.coin_address?.toLowerCase() ?? ''
      for (const launch of launches) {
        const hit =
          (!!ruleSym && normalize(launch.symbol) === ruleSym) ||
          (!!ruleAddr && launch.address.toLowerCase() === ruleAddr)
        if (hit) rejected.add(launch.address.toLowerCase())
      }
    }
  } catch {
    /* phrase lexical blocks still apply in the scorer */
  }
  return rejected
}

/**
 * Examples with lore vectors:
 * - bad examples veto when this post≈that taught lore for the same mint.
 * - good examples boost when this post≈that taught lore for the same mint.
 */
async function evaluateExampleVectors(
  launches: Launch[],
  summaryText: string,
  examples: MatchExample[],
): Promise<{ rejected: Set<string>; goodReasons: Map<string, string> }> {
  const rejected = new Set<string>()
  const goodReasons = new Map<string, string>()
  const valid = examples.filter((ex) => ex.lore_text.trim().length >= 8)
  if (!valid.length || !summaryText.trim()) return { rejected, goodReasons }

  try {
    const { getGeminiKey, geminiEmbedBatch, EMBED_MODEL } = await import(
      '#/modules/index/gemini'
    )
    const { dbAllInChunks, getDb } = await import('#/data/db')
    const db = await getDb()
    if (!db || !getGeminiKey()) return { rejected, goodReasons }

    const postHash = await textHash(summaryText)
    const loreRows = await Promise.all(
      valid.map(async (ex) => ({
        ex,
        hash: await textHash(ex.lore_text.trim()),
      })),
    )
    const hashes = [postHash, ...loreRows.map((row) => row.hash)]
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
        /* ignore */
      }
    }
    let postVec = vectors.get(postHash) ?? null
    if (!postVec) {
      const [vector] = await geminiEmbedBatch([summaryText])
      if (vector?.length) postVec = vector
    }
    if (!postVec) return { rejected, goodReasons }

    const missing = loreRows.filter((row) => !vectors.has(row.hash)).slice(0, 8)
    if (missing.length) {
      const embedded = await geminiEmbedBatch(
        missing.map((row) => row.ex.lore_text.trim()),
      )
      for (let i = 0; i < missing.length; i++) {
        const vector = embedded[i]
        if (!vector?.length) continue
        vectors.set(missing[i]!.hash, vector)
      }
    }

    for (const row of loreRows) {
      const loreVec = vectors.get(row.hash)
      if (!loreVec) continue
      const cos = cosineSimilarity(postVec, loreVec)
      if (cos < STORY_MATCH_THRESHOLD) continue
      const exSym = normalize(row.ex.coin_symbol)
      const exAddr = row.ex.coin_address?.toLowerCase() ?? ''
      const exName = normalize(row.ex.coin_name)
      for (const launch of launches) {
        const hit =
          (!!exAddr && launch.address.toLowerCase() === exAddr) ||
          (!!exSym && normalize(launch.symbol) === exSym) ||
          (!!exName && normalize(launch.name) === exName)
        if (!hit) continue
        const addrKey = launch.address.toLowerCase()
        if (row.ex.label === 'bad') {
          rejected.add(addrKey)
        } else if (!goodReasons.has(addrKey)) {
          goodReasons.set(
            addrKey,
            row.ex.understanding
              ? `learned: ${row.ex.understanding.slice(0, 72)}`
              : `learned GOOD (cosine ${cos.toFixed(2)})`,
          )
        }
      }
    }
  } catch {
    /* Jaccard path remains */
  }
  return { rejected, goodReasons }
}

/**
 * Two steps. Cosine decides who may match when the coin has a story.
 * Gemini confirms that short list — same story required. It cannot add a drop.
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

  const summary = narrativeEmbedText(input)
  const ranked = await rankCoinStories(summary, launches)
  const storyCosines = new Map(ranked.map((row) => [row.address, row.cosine]))
  const topCosine = ranked.reduce(
    (best, row) => (row.cosine > best ? row.cosine : best),
    0,
  )

  const postText = [input.title, input.coinHook ?? '', ...(input.bodies ?? [])]
    .filter((part) => part.trim().length > 0)
    .join('\n')
  const liveOnly =
    opts?.liveOnly ?? launches.some((l) => !isDemoLaunch(l))
  const pool = liveOnly ? launches.filter((l) => !isDemoLaunch(l)) : launches

  const [negRejects, exampleVectors, lockedAll] = await Promise.all([
    negativeVectorRejects(pool, postText, ctx.rules ?? []),
    evaluateExampleVectors(pool, summary, ctx.examples ?? []),
    adminRuleForceMatches(pool, postText, ctx.rules ?? []),
  ])
  const blocked = new Set([...negRejects, ...exampleVectors.rejected])
  const lockedAddrs = new Set(
    lockedAll
      .filter((m) => !blocked.has(m.launch.address.toLowerCase()))
      .map((m) => m.launch.address.toLowerCase()),
  )

  const rulesStrict = matchLaunchesToNarrative(launches, input, {
    ...opts,
    ctx,
    minScore,
    limit,
    storyCosines,
    exampleGoodReasons: exampleVectors.goodReasons,
  }).filter((m) => !blocked.has(m.launch.address.toLowerCase()))

  const verified = pool.filter((launch) => {
    const key = launch.address.toLowerCase()
    if (blocked.has(key)) return false
    const positiveLocked =
      lockedAddrs.has(key) ||
      positiveRuleHitsLaunch(launch, postText, ctx.rules ?? [])
    if (positiveLocked) return true
    const cosine = storyCosines.get(key)
    const described = launchHasTokenNarrative(launch)
    if (described) {
      if (!coinStoryRelates(cosine)) return false
      if (
        cosine != null &&
        topCosine > 0 &&
        topCosine - cosine > STORY_MATCH_MARGIN
      ) {
        return false
      }
      return true
    }
    return (
      coinStoryRelates(cosine) ||
      (cosine == null &&
        (postNamesCoin(launch, postText) || statusNamesNarrative(launch, input)))
    )
  })
  if (!verified.length) return []

  const locked = lockedAll.filter((m) =>
    verified.some(
      (l) => l.address.toLowerCase() === m.launch.address.toLowerCase(),
    ),
  )
  if (locked.length) {
    return locked.slice(0, limit)
  }

  const rulesOnVerified = rulesStrict.filter((match) =>
    verified.some(
      (launch) => launch.address.toLowerCase() === match.launch.address.toLowerCase(),
    ),
  )
  if (!wantGemini) {
    return rulesOnVerified.filter(
      (m) =>
        !launchHasTokenNarrative(m.launch) ||
        coinStoryRelates(storyCosines.get(m.launch.address.toLowerCase())),
    )
  }

  const { formatRulesForPrompt } = await import('#/modules/index/matchBrief')

  try {
    const picks = await geminiPickMatches({
      brief: ctx.prompt ?? '',
      rulesBlock: formatRulesForPrompt(ctx.rules ?? []),
      loreTitle: input.title,
      loreThesis: input.thesis ?? '',
      loreBodies: input.bodies,
      coinHook: input.coinHook ?? null,
      examples: (ctx.examples ?? []).map((e) => ({
        label: e.label,
        lore_text: e.lore_text,
        coin_symbol: e.coin_symbol,
        coin_name: e.coin_name,
        note: e.note,
        understanding: e.understanding,
      })),
      candidates: verified.slice(0, 12).map((l) => {
        const story = tokenNarrativeText(l) || linkedStatus(l)?.text || l.description
        return {
          address: l.address,
          symbol: l.symbol,
          name: l.name,
          venue: l.venue,
          story: story || null,
          storyFrom: linkedStatus(l)
            ? 'status'
            : l.description
              ? 'profile'
              : null,
          cosine: storyCosines.get(l.address.toLowerCase()) ?? null,
        }
      }),
    })

    const byAddr = new Map(verified.map((l) => [l.address.toLowerCase(), l]))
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
    // Undescribed shells may keep lexical/name hits. Described coins need Gemini.
    for (const m of rulesOnVerified) {
      if (launchHasTokenNarrative(m.launch)) continue
      const key = m.launch.address.toLowerCase()
      if (
        !postNamesCoin(m.launch, postText) &&
        !statusNamesNarrative(m.launch, input)
      ) {
        continue
      }
      merged.set(key, m)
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
    // No lexical-only fallback for described coins when Gemini errors.
    return rulesOnVerified.filter(
      (m) =>
        !launchHasTokenNarrative(m.launch) ||
        coinStoryRelates(storyCosines.get(m.launch.address.toLowerCase())),
    )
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
