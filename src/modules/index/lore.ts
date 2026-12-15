/**
 * Early narrative gate:
 * 1) Block untoward / negative content
 * 2) Score whether lore is worth following (attention prediction, not just current likes)
 * 3) Extract a clear coinable hook
 */

export type LoreType =
  | 'viral_phrase'
  | 'person_or_animal'
  | 'celebrity'
  | 'crypto_personality'
  | 'meme_or_video'
  | 'news'
  | 'software_ai'
  | 'github_builder'
  | 'creator'
  | 'charity'
  | 'rediscovered'
  | 'other'

export type LoreVerdict = {
  safe: boolean
  blockReasons: string[]
  loreScore: number
  loreType: LoreType
  coinHook: string | null
  reasons: string[]
  worthFollowing: boolean
}

/** Hard-block patterns — tragedy, gore, hate, crime, explicit harm. */
const BLOCK_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /\b(killed|murder|massacre|shooting|stabbed|beheaded|dead body|bodies found)\b/i,
    reason: 'violence / tragedy',
  },
  {
    re: /\b(suicide|self[- ]harm|overdose death)\b/i,
    reason: 'self-harm',
  },
  {
    re: /\b(rape|sexual assault|child abuse|csam|grooming)\b/i,
    reason: 'sexual violence / exploitation',
  },
  {
    re: /\b(terrorist|bombing|hostage execution)\b/i,
    reason: 'terror / mass harm',
  },
  {
    re: /\b(nazi|white power|racial slur)\b/i,
    reason: 'hate',
  },
  {
    re: /\b(gore|decapitat|dismember)\b/i,
    reason: 'gore',
  },
  {
    re: /\b(school shooting|active shooter)\b/i,
    reason: 'active crisis',
  },
]

/** Soft-negative news that rarely makes good trench lore. */
const SOFT_NEGATIVE: RegExp[] = [
  /\b(layoff|bankrupt|recession crash|war crimes|genocide)\b/i,
  /\b(fraud indictment|arrested for|charged with murder)\b/i,
  /\b(natural disaster death|earthquake death|flood death)\b/i,
]

const SPREAD_CUES: RegExp[] = [
  /\b(funny|hilarious|lol|lmao|relatable|cute|wholesome|based|sigma|aura)\b/i,
  /\b(meme|viral|trend|caught in 4k|main character)\b/i,
  /\b(controversial|unhinged|wild|insane|crazy|plot twist)\b/i,
  /\b(useful|tool|open source|ai|agent|github)\b/i,
  /\b(cat|dog|frog|capybara|hamster|raccoon|otter)\b/i,
]

const COIN_PHRASE =
  /\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3}|\$[A-Z]{2,10}|"[^"]{2,40}"|'[^']{2,40}')\b/g

const SOURCE_WEIGHT: Record<string, number> = {
  x: 12,
  youtube: 11,
  news: 6,
  sports: 7,
}

export function evaluateLore(input: {
  title: string
  body: string
  entities?: string[]
  engagement?: number
  source?: string
  signalCount?: number
}): LoreVerdict {
  const text = `${input.title}\n${input.body}`
  const blockReasons: string[] = []

  for (const { re, reason } of BLOCK_PATTERNS) {
    if (re.test(text)) blockReasons.push(reason)
  }
  for (const re of SOFT_NEGATIVE) {
    if (re.test(text)) blockReasons.push('heavy negative news')
  }

  const safe = blockReasons.length === 0
  const reasons: string[] = []
  let score = 28

  // Room for more exposure — early / not already saturated by engagement alone
  const engagement = input.engagement ?? 0
  if (engagement > 0 && engagement < 50_000) {
    score += 14
    reasons.push('still early — room for more exposure')
  } else if (engagement >= 50_000 && engagement < 500_000) {
    score += 6
    reasons.push('growing but not fully saturated')
  } else if (engagement >= 500_000) {
    score -= 8
    reasons.push('already very seen — less edge')
  } else {
    score += 10
    reasons.push('fresh / low engagement surface')
  }

  // Source importance (proxy — real influencer graph later)
  const sourceBoost = SOURCE_WEIGHT[input.source ?? ''] ?? 4
  score += sourceBoost
  if (sourceBoost >= 10) reasons.push('source channel tends to spread')

  // Content strength / shareability
  let spreadHits = 0
  for (const re of SPREAD_CUES) {
    if (re.test(text)) spreadHits += 1
  }
  if (spreadHits > 0) {
    score += Math.min(18, spreadHits * 6)
    reasons.push('content has clear shareable hooks')
  }

  // Quick to understand
  const words = text.trim().split(/\s+/).length
  if (words > 0 && words <= 40) {
    score += 10
    reasons.push('narrative is quick to grasp')
  } else if (words <= 80) {
    score += 4
  } else {
    score -= 4
    reasons.push('dense — harder for trenchers to copy fast')
  }

  // Reason for attention to continue (multiple signals / entities)
  const entityCount = input.entities?.length ?? 0
  const signalCount = input.signalCount ?? 1
  if (signalCount >= 2 || entityCount >= 3) {
    score += 10
    reasons.push('more than a one-post flash')
  }

  // Coinability
  const coinHook = extractCoinHook(text, input.entities ?? [])
  if (coinHook) {
    score += 16
    reasons.push(`clear coinable hook: ${coinHook}`)
  } else {
    score -= 6
    reasons.push('no obvious tokenizable representation yet')
  }

  const loreType = classifyLoreType(text)
  if (loreType !== 'other' && loreType !== 'news') {
    score += 6
  }
  if (loreType === 'news' && !coinHook) {
    score -= 8
  }

  const loreScore = Math.min(100, Math.max(0, Math.round(score)))
  const isSocial =
    input.source === 'x' ||
    input.source === 'youtube' ||
    input.source === 'news'
  // Prefer coin hooks, but never block live social/news that clears safety.
  const hook =
    coinHook ??
    (isSocial ? pickSocialHook(text, input.entities ?? []) : null)
  // News RSS engagement is capped ~20; treat all safe social/news as followable
  // once score clears a low bar so Pulse actually gets fresh cards.
  const worthFollowing =
    safe &&
    (isSocial
      ? loreScore >= 32
      : loreScore >= 52 && Boolean(hook))

  return {
    safe,
    blockReasons: [...new Set(blockReasons)],
    loreScore,
    loreType,
    coinHook: hook,
    reasons,
    worthFollowing,
  }
}

function pickSocialHook(text: string, entities: string[]): string | null {
  const fromExtract = extractCoinHook(text, entities)
  if (fromExtract) return fromExtract
  const words = text
    .replace(/https?:\/\/\S+/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 4)
  if (words.length >= 2) return words.join(' ').slice(0, 40)
  return words[0] ?? null
}

export function extractCoinHook(
  text: string,
  entities: string[],
): string | null {
  // Prefer an explicit quoted phrase (e.g. "DCA Warriors") — that is what people tokenize.
  const quoted =
    text.match(/"([^"]{2,40})"/)?.[1] || text.match(/'([^']{2,40})'/)?.[1]
  if (quoted) return quoted.trim()

  // Social hashtags are a common coinable surface
  const tags = [...text.matchAll(/#([\w\u00c0-\u024f]{2,32})/g)].map((m) => m[1]!)
  const skipTag = /^(fyp|foryou|foryoupage|viral|xyzbca|fy|capcut)$/i
  const goodTag = tags.find((t) => !skipTag.test(t))
  if (goodTag) return `#${goodTag}`

  // Multi-word Title Case / $TICKER from the body before bare entity tickers
  const phrases = [...text.matchAll(COIN_PHRASE)]
    .map((m) => m[1]?.trim())
    .filter(Boolean)
    .filter((p) => (p!.match(/\s/g)?.length ?? 0) >= 1 || p!.startsWith('$'))
  if (phrases[0]) return phrases[0]

  const ticker = entities.find((e) => /^\$?[A-Z]{2,10}$/.test(e))
  if (ticker) return ticker.startsWith('$') ? ticker : `$${ticker}`

  const animal = text.match(
    /\b(cat|dog|frog|capybara|hamster|raccoon|otter|pepe|wojak)\b/i,
  )
  if (animal) return animal[1]

  const strongEntity = entities.find(
    (e) =>
      e.length > 3 &&
      e !== e.toUpperCase() &&
      !/^(viral-rise|discover|search)$/i.test(e),
  )
  return strongEntity ?? null
}

export function classifyLoreType(text: string): LoreType {
  if (/\b(github|open.?source|ai agent|sdk|cli)\b/i.test(text)) return 'software_ai'
  if (/\b(elon|trump|celebrity|actress|rapper|athlete)\b/i.test(text))
    return 'celebrity'
  if (/\b(ct |crypto twitter|kobushi|trench|pump\.fun|dex)\b/i.test(text))
    return 'crypto_personality'
  if (/\b(cat|dog|frog|capybara|hamster|animal)\b/i.test(text))
    return 'person_or_animal'
  if (/\b(meme|viral video|clip)\b/i.test(text)) return 'meme_or_video'
  if (/\b(charity|donate|fundraiser)\b/i.test(text)) return 'charity'
  if (/\b(rediscover|throwback|old tweet|from 20\d\d)\b/i.test(text))
    return 'rediscovered'
  if (/\b(breaking|headline|reports that)\b/i.test(text)) return 'news'
  if (/\$[A-Z]{2,10}|".+"|'.+'|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/.test(text))
    return 'viral_phrase'
  return 'other'
}

export function loreTypeLabel(t: LoreType): string {
  const map: Record<LoreType, string> = {
    viral_phrase: 'Viral phrase',
    person_or_animal: 'Person / animal',
    celebrity: 'Celebrity',
    crypto_personality: 'Crypto lore',
    meme_or_video: 'Meme / video',
    news: 'News',
    software_ai: 'Software / AI',
    github_builder: 'Builder',
    creator: 'Creator',
    charity: 'Cause',
    rediscovered: 'Rediscovered',
    other: 'Lore',
  }
  return map[t]
}

export type MemeFitTagId =
  | 'music_trailer'
  | 'paid_promo'
  | 'educational'
  | 'dry_corporate'
  | 'animal_mascot'
  | 'absurd_viral'
  | 'cult_meta'
  | 'neutral'

export type MemeFitVerdict = {
  id: MemeFitTagId
  kind: 'low' | 'high' | 'neutral'
  label: string | null
  reason: string
  /** Applied to R0 beta so music videos, trailers, promos, and how-to articles stay in Early. */
  betaMultiplier: number
}

const MUSIC_TRAILER_RE =
  /(?:\s[-–—]\s[A-Za-z0-9 .&']+\s-\sTopic\b|\bOfficial\s+(?:Music\s+Video|Lyric\s+Video|Audio|Video|Trailer|Teaser)\b|\b(?:Trailer\s+#?\d+|Full\s+Album|Visualizer|VEVO)\b|\b(?:ft\.|feat\.)\s+[A-Z])/i

const PAID_PROMO_RE =
  /(?:\b(?:sponsored|partnered\s+with|paid\s+partnership|presale\s+live|airdrop\s+live|whitelist\s+open|claim\s+your\s+airdrop|follow\s*(?:&|and)\s*rt|tag\s+\d+\s+friends|giveaway\s+alert|use\s+my\s+code)\b|#ad\b|#sponsored\b)/i

const EDUCATIONAL_RE =
  /(?:^(?:how\s+to|what\s+is|what\s+are|why\s+does|when\s+to|guide\s+to|step[- ]by[- ]step)\b|\b(?:similarities\s+and\s+differences|in\s+\d+\s+easy\s+steps|\d+\s+(?:best|ways|tips|things|reasons|steps)\s+(?:to|for)|beginner'?s\s+guide|everything\s+you\s+need\s+to\s+know|explained:|tutorial)\b)/i

const ANIMAL_MASCOT_RE =
  /\b(?:cat|kitten|dog|puppy|shiba|frog|toad|capybara|hamster|raccoon|otter|hippo|dibbler|rhino|turtle|tortoise|penguin|monkey|orangutan|gorilla|squirrel|duck|goose|hawk|owl|bear|panda|goat|pig|cow|zoo|mascot|pet)\b/i

const ABSURD_VIRAL_RE =
  /\b(?:caught\s+in\s+4k|plot\s+twist|unhinged|bizarre|accidentally|hilarious|arrested\s+for|ejected\s+for|traced\s+the\s+shape|goes\s+viral\s+after|went\s+viral|main\s+character|stunt|prank)\b/i

const DRY_CORPORATE_RE =
  /\b(?:quarterly\s+earnings|q[1-4]\s+revenue|interest\s+rates|supply\s+chain|b2b\s+saas|enterprise\s+software|regulatory\s+compliance|subcommittee|antitrust\s+lawsuit|market\s+cap\s+reaches|analyst\s+rating|dividend)\b/i

/**
 * Evaluate whether a story is good memecoin material ("Trench Fit") vs
 * high-view noise (music videos, movie trailers, paid promos, how-to guides).
 */
export function evaluateMemeFit(input: {
  title: string
  body?: string | null
  loreType?: string | null
  coinHook?: string | null
}): MemeFitVerdict {
  const title = (input.title ?? '').trim()
  const body = (input.body ?? '').trim()
  const combined = `${title}\n${body}`

  if (MUSIC_TRAILER_RE.test(combined)) {
    return {
      id: 'music_trailer',
      kind: 'low',
      label: 'Music / Trailer · Low Meme Fit',
      reason:
        'Music videos, topic uploads, and movie trailers get passive chart views on YouTube without organic trench tokenization.',
      betaMultiplier: 0.3,
    }
  }

  if (PAID_PROMO_RE.test(combined)) {
    return {
      id: 'paid_promo',
      kind: 'low',
      label: 'Promo / Shill · Low Meme Fit',
      reason:
        'Sponsored posts, giveaways, and engagement-farm promos inflate likes/retweets without real lore conviction.',
      betaMultiplier: 0.25,
    }
  }

  if (EDUCATIONAL_RE.test(title) || EDUCATIONAL_RE.test(combined)) {
    return {
      id: 'educational',
      kind: 'low',
      label: 'How-To / Edu · Low Meme Fit',
      reason:
        'Educational explainers, listicles, and how-to guides rarely have a character, mascot, or absurd hook to tokenize.',
      betaMultiplier: 0.35,
    }
  }

  if (ANIMAL_MASCOT_RE.test(combined)) {
    return {
      id: 'animal_mascot',
      kind: 'high',
      label: 'High Meme Fit · Mascot / Animal',
      reason:
        'Named animals, zoo stories, and distinct creatures are top-tier trench lore with instant visual identity.',
      betaMultiplier: 1.15,
    }
  }

  if (ABSURD_VIRAL_RE.test(combined)) {
    return {
      id: 'absurd_viral',
      kind: 'high',
      label: 'High Meme Fit · Viral Stunt',
      reason:
        'Absurd real-world stunts, funny incidents, and viral moments translate directly into memecoin tickers.',
      betaMultiplier: 1.1,
    }
  }

  if (
    DRY_CORPORATE_RE.test(combined) &&
    input.loreType !== 'meme_or_video' &&
    input.loreType !== 'person_or_animal'
  ) {
    return {
      id: 'dry_corporate',
      kind: 'low',
      label: 'Corporate / Macro · Low Meme Fit',
      reason:
        'Dry corporate, policy, or macro headlines lack a character or memeable hook unless tied to a viral stunt.',
      betaMultiplier: 0.55,
    }
  }

  if (
    input.coinHook &&
    (input.coinHook.startsWith('$') || input.coinHook.startsWith('#'))
  ) {
    return {
      id: 'cult_meta',
      kind: 'high',
      label: 'High Meme Fit · Ticker Hook',
      reason:
        'Carries an explicit $TICKER or hashtag hook that trenchers can rally around immediately.',
      betaMultiplier: 1.05,
    }
  }

  return {
    id: 'neutral',
    kind: 'neutral',
    label: null,
    reason: 'Standard narrative — watch for cross-platform bridge and velocity.',
    betaMultiplier: 1,
  }
}
