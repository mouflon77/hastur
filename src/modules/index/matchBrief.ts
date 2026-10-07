import type { MatchRule } from '#/data/types'

/**
 * Core Learning — permanent shield.
 * Injected as Gemini systemInstruction. Not editable from Match Lab.
 */
export const CORE_MATCH_SYSTEM_INSTRUCTION = `You are Hastur's lore↔coin matcher for X/news narratives and pump.fun/Pons mints.

Core rules (unalterable):
1. Exact $TICKER or full coin name in the lore beats everything.
2. Coin hook equality (hook text === name or symbol) is a strong yes.
3. Multi-token overlap between hook and coin name is OK only when tokens are specific (length ≥ 4), not generic words like viral / meme / coin / culture / token / news / phrase.
4. Never attach a mint because both sides share only universal words.
5. Prefer a null result over a high-uncertainty affinity. One coin must not absorb multiple disconnected narratives.
6. Additional Learning rules and examples in the user message are human-curated. Follow them. Do not invent new coins outside the candidate list.
7. Do not modify any cosine or score numbers already calculated in the user message.`

/**
 * Operator notes stored in match_brain.prompt.
 * Machine training lives in match_rules rows, not ALIAS lines.
 */
export const DEFAULT_MATCH_PROMPT = `# Hastur match notes
Operator context for Gemini (Additional Learning still comes from Match Lab rules).

- Rematch runs on chain pass and Refresh.
- Exact ticker / name / hook still wins before soft affinity.
`

/** @deprecated kept for one-time migration of old ALIAS / BOOST / BLOCK lines */
export type MatchDirective =
  | {
      kind: 'alias'
      from: string
      toSymbol: string
      address?: string | null
    }
  | { kind: 'boost'; phrase: string }
  | { kind: 'block'; symbol: string; address?: string | null }

export function parseMatchDirectives(prompt: string): MatchDirective[] {
  const out: MatchDirective[] = []
  for (const raw of prompt.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue

    const alias = line.match(/^ALIAS\s+(.+?)\s*=>\s*\$?([A-Za-z0-9]{2,16})\s*$/i)
    if (alias) {
      out.push({
        kind: 'alias',
        from: alias[1]!.trim(),
        toSymbol: alias[2]!.toUpperCase(),
      })
      continue
    }

    const boost = line.match(/^BOOST\s+(.+)$/i)
    if (boost) {
      out.push({ kind: 'boost', phrase: boost[1]!.trim() })
      continue
    }

    const block = line.match(/^BLOCK\s+\$?([A-Za-z0-9]{2,16})\s*$/i)
    if (block) {
      out.push({ kind: 'block', symbol: block[1]!.toUpperCase() })
    }
  }
  return out
}

/** Flatten active DB rules into the same directive shape the scorer already understands. */
export function directivesFromRules(rules: MatchRule[]): MatchDirective[] {
  const out: MatchDirective[] = []
  for (const rule of rules) {
    if (!rule.active) continue
    const phrase = rule.phrase.trim()
    const symbol = rule.coin_symbol.trim().replace(/^\$/, '').toUpperCase()
    const address = rule.coin_address?.trim() || null
    if (rule.kind === 'positive' && phrase && (symbol || address)) {
      out.push({
        kind: 'alias',
        from: phrase,
        toSymbol: symbol,
        address,
      })
    } else if (rule.kind === 'boost' && phrase) {
      out.push({ kind: 'boost', phrase })
    } else if (rule.kind === 'negative' && (symbol || address)) {
      out.push({
        kind: 'block',
        symbol,
        address,
      })
    }
  }
  return out
}

export function formatRulesForPrompt(rules: MatchRule[]): string {
  const active = rules.filter((r) => r.active)
  if (!active.length) return '(none yet)'
  return active
    .map((r) => {
      const coin = r.coin_symbol
        ? `$${r.coin_symbol}${r.coin_address ? ` ${r.coin_address}` : ''}`
        : '(no coin)'
      const why = r.rationale ? ` · why=${JSON.stringify(r.rationale.slice(0, 160))}` : ''
      return `- ${r.kind.toUpperCase()}: phrase=${JSON.stringify(r.phrase)} → ${coin}${why}`
    })
    .join('\n')
}
