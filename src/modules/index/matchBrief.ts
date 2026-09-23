/**
 * Default working brief for lore ↔ coin matching.
 * Editable in Settings. Lines starting with ALIAS / BOOST / BLOCK are machine-read.
 */
export const DEFAULT_MATCH_PROMPT = `# Hastur match brief
Goal: link TikTok / news lore to real pump.fun or Pons coins — only when a trencher
would agree the coin is *that* story.

## Core rules
1. Exact $TICKER or full coin name in the lore beats everything.
2. Coin hook equality (hook text === name or symbol) is a strong yes.
3. Multi-token overlap between hook and coin name is OK when tokens are specific
   (length ≥ 4), not generic words like viral / meme / coin.
4. Never attach a mint because both sides say "viral", "culture", "news", or "phrase".
5. One coin must not glue onto every narrative — prefer no match over a weak one.

## How TikTok feeds into this
- Creative Center hashtags / hooks become the narrative coin_hook and title.
- We match that text against indexed launch name + symbol from DexScreener / chain.
- Rematch runs on every 15-minute chain pass and on Refresh.

## Learnable directives (one per line — the matcher parses these)
# ALIAS <lore phrase> => <SYMBOL>
# BOOST <word or phrase>
# BLOCK <SYMBOL>          — require exact ticker in lore before linking this mint
ALIAS gonta => GONTA
ALIAS capybara => GONTA
BOOST hashtag
`

export type MatchDirective =
  | { kind: 'alias'; from: string; toSymbol: string }
  | { kind: 'boost'; phrase: string }
  | { kind: 'block'; symbol: string }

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
