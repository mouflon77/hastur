import { dbAll, dbFirst, dbRun, getDb, newId, nowIso } from '#/data/db'
import {
  memoryDeleteMatchRule,
  memoryListMatchRules,
  memorySetMatchRuleActive,
  memoryUpsertMatchRule,
} from '#/data/memory'
import { mapMatchRule } from '#/data/rows'
import type { MatchRule, MatchRuleKind } from '#/data/types'
import { textHash } from '#/modules/index/narrativeRank'

export type MatchRuleInput = {
  id?: string
  kind: MatchRuleKind
  phrase: string
  coin_symbol?: string
  coin_name?: string
  coin_address?: string | null
  rationale: string
  active?: boolean
  created_by?: string | null
}

async function refreshContext() {
  const { getMatchBrain } = await import('#/data/queries/match')
  const { contextFromBrain, setMatchContext } = await import('#/modules/index/match')
  setMatchContext(contextFromBrain(await getMatchBrain()))
}

export async function listMatchRules(): Promise<MatchRule[]> {
  const db = await getDb()
  if (!db) return memoryListMatchRules()
  try {
    const rows = await dbAll(
      db,
      `SELECT * FROM match_rules ORDER BY active DESC, updated_at DESC LIMIT 300`,
    )
    return rows.map(mapMatchRule)
  } catch {
    return []
  }
}

export async function upsertMatchRule(input: MatchRuleInput): Promise<MatchRule> {
  const phrase = input.phrase.trim()
  const rationale = input.rationale.trim()
  if (!phrase) throw new Error('Give the rule a phrase or lore snippet')
  if (!rationale) throw new Error('Add a short reason so Gemini can use it')
  if (input.kind !== 'boost') {
    const symbol = (input.coin_symbol ?? '').trim().replace(/^\$/, '')
    const address = (input.coin_address ?? '').trim()
    if (!symbol && !address) {
      throw new Error('Positive and negative rules need a coin symbol or CA')
    }
  }

  const now = nowIso()
  const db = await getDb()
  if (!db) {
    const row = memoryUpsertMatchRule({
      ...input,
      phrase,
      rationale,
    })
    await refreshContext()
    return row
  }

  const id = input.id?.trim() || newId()
  const existing = input.id
    ? await dbFirst<{ id: string; created_at: string }>(
        db,
        `SELECT id, created_at FROM match_rules WHERE id = ?`,
        [id],
      )
    : null

  let phrase_hash: string | null = null
  try {
    phrase_hash = await textHash(phrase)
    if (input.kind === 'positive') {
      const { cacheSummaryVectors } = await import('#/modules/index/narrativeRank')
      await cacheSummaryVectors([phrase])
    }
  } catch {
    phrase_hash = null
  }

  const row: MatchRule = {
    id,
    kind: input.kind,
    phrase,
    coin_symbol: (input.coin_symbol ?? '').trim().replace(/^\$/, '').toUpperCase(),
    coin_name: (input.coin_name ?? '').trim(),
    coin_address: input.coin_address?.trim() || null,
    rationale,
    active: input.active ?? true,
    phrase_hash,
    created_at: existing ? String(existing.created_at) : now,
    updated_at: now,
    created_by: input.created_by ?? null,
  }

  await dbRun(
    db,
    `INSERT INTO match_rules
      (id, kind, phrase, coin_symbol, coin_name, coin_address, rationale, active, phrase_hash, created_at, updated_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       kind = excluded.kind,
       phrase = excluded.phrase,
       coin_symbol = excluded.coin_symbol,
       coin_name = excluded.coin_name,
       coin_address = excluded.coin_address,
       rationale = excluded.rationale,
       active = excluded.active,
       phrase_hash = excluded.phrase_hash,
       updated_at = excluded.updated_at`,
    [
      row.id,
      row.kind,
      row.phrase,
      row.coin_symbol,
      row.coin_name,
      row.coin_address,
      row.rationale,
      row.active ? 1 : 0,
      row.phrase_hash,
      row.created_at,
      row.updated_at,
      row.created_by,
    ],
  )
  await refreshContext()
  return row
}

export async function setMatchRuleActive(
  id: string,
  active: boolean,
): Promise<void> {
  const db = await getDb()
  if (!db) {
    memorySetMatchRuleActive(id, active)
    await refreshContext()
    return
  }
  await dbRun(
    db,
    `UPDATE match_rules SET active = ?, updated_at = ? WHERE id = ?`,
    [active ? 1 : 0, nowIso(), id],
  )
  await refreshContext()
}

export async function deleteMatchRule(id: string): Promise<void> {
  const db = await getDb()
  if (!db) {
    memoryDeleteMatchRule(id)
    await refreshContext()
    return
  }
  await dbRun(db, `DELETE FROM match_rules WHERE id = ?`, [id])
  await refreshContext()
}

/** One-time: copy ALIAS / BOOST / BLOCK lines from the brief into match_rules. */
export async function migratePromptDirectivesToRules(): Promise<number> {
  const db = await getDb()
  if (!db) return 0
  const count = await dbFirst<{ c: number }>(
    db,
    `SELECT COUNT(*) as c FROM match_rules`,
  )
  if (Number(count?.c) > 0) return 0

  const brain = await dbFirst<{ prompt: string }>(
    db,
    `SELECT prompt FROM match_brain WHERE id = 1`,
  )
  if (!brain?.prompt) return 0
  const { parseMatchDirectives } = await import('#/modules/index/matchBrief')
  const directives = parseMatchDirectives(String(brain.prompt))
  let n = 0
  for (const d of directives) {
    if (d.kind === 'alias') {
      await upsertMatchRule({
        kind: 'positive',
        phrase: d.from,
        coin_symbol: d.toSymbol,
        rationale: `Migrated from ALIAS ${d.from} => $${d.toSymbol}`,
        created_by: 'migrate',
      })
      n += 1
    } else if (d.kind === 'boost') {
      await upsertMatchRule({
        kind: 'boost',
        phrase: d.phrase,
        rationale: `Migrated from BOOST ${d.phrase}`,
        created_by: 'migrate',
      })
      n += 1
    } else if (d.kind === 'block') {
      await upsertMatchRule({
        kind: 'negative',
        phrase: d.symbol,
        coin_symbol: d.symbol,
        rationale: `Migrated from BLOCK $${d.symbol}`,
        created_by: 'migrate',
      })
      n += 1
    }
  }
  return n
}

