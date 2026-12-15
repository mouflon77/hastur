import { asNumber, parseJsonArray } from '#/data/db'
import type {
  Launch,
  LaunchSocial,
  LifecycleSettings,
  MatchExample,
  MatchExampleLabel,
  MatchRule,
  Narrative,
  Signal,
  SignalSource,
  Venue,
} from '#/data/types'

export function mapLaunch(row: Record<string, unknown>): Launch {
  return {
    id: String(row.id),
    venue: row.venue as Venue,
    chain: String(row.chain),
    address: String(row.address),
    name: String(row.name),
    symbol: String(row.symbol),
    uri: row.uri == null ? null : String(row.uri),
    description: row.description == null ? null : String(row.description),
    socials: mapSocials(row.socials),
    lifecycle_stage: row.lifecycle_stage as Launch['lifecycle_stage'],
    launched_at: String(row.launched_at),
    graduated_at: row.graduated_at == null ? null : String(row.graduated_at),
    ath_usd: asNumber(row.ath_usd),
    ath_at: row.ath_at == null ? null : String(row.ath_at),
    dust_at: row.dust_at == null ? null : String(row.dust_at),
    first_price_usd: asNumber(row.first_price_usd),
    final_price_usd: asNumber(row.final_price_usd),
    final_mcap_usd: asNumber(row.final_mcap_usd),
    total_supply: asNumber(row.total_supply),
    final_fdv_usd: asNumber(row.final_fdv_usd),
    ath_fdv_usd: asNumber(row.ath_fdv_usd),
    ath_fdv_at: row.ath_fdv_at == null ? null : String(row.ath_fdv_at),
    price_source: row.price_source == null ? null : String(row.price_source),
  }
}

function mapSocials(raw: unknown): LaunchSocial[] | null {
  if (raw == null || raw === '') return null
  try {
    const parsed = JSON.parse(String(raw)) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const row = item as Record<string, unknown>
      const url = String(row.url ?? '')
      if (!url.startsWith('http')) return []
      return [
        {
          type: String(row.type ?? 'social'),
          url,
          text: row.text == null || row.text === '' ? null : String(row.text),
          kind:
            row.kind === 'status' || row.kind === 'profile' ? row.kind : null,
          status_id: row.status_id == null ? null : String(row.status_id),
          occurred_at: row.occurred_at == null ? null : String(row.occurred_at),
          engagement:
            row.engagement == null || row.engagement === ''
              ? null
              : Number(row.engagement),
        },
      ]
    })
  } catch {
    return []
  }
}

export function mapSignal(row: Record<string, unknown>): Signal {
  return {
    id: String(row.id),
    source: row.source as SignalSource,
    source_id: String(row.source_id),
    body: String(row.body),
    url: row.url == null ? null : String(row.url),
    entities: parseJsonArray(row.entities),
    engagement: Number(row.engagement) || 0,
    occurred_at: String(row.occurred_at),
  }
}

export function mapNarrative(row: Record<string, unknown>): Narrative {
  return {
    id: String(row.id),
    slug: String(row.slug),
    share_code:
      typeof row.share_code === 'string' ? row.share_code.trim().toLowerCase() : '',
    title: String(row.title),
    thesis: String(row.thesis)
      .replace(
        /\s*If other trenchers see this next, the ask is whether the same opportunity is obvious\.?/g,
        '',
      )
      .trim(),
    category: row.category as Narrative['category'],
    stage: row.stage as Narrative['stage'],
    attention: Number(row.attention) || 0,
    gap: Number(row.gap) || 0,
    velocity: Number(row.velocity) || 0,
    s_conv: asNumber(row.s_conv),
    s_fringe: asNumber(row.s_fringe),
    v_abn: asNumber(row.v_abn),
    r0: asNumber(row.r0),
    r0_peak: asNumber(row.r0_peak) ?? asNumber(row.r0),
    r0_peak_at:
      row.r0_peak_at == null ? null : String(row.r0_peak_at),
    sentiment_band:
      row.sentiment_band === 'controlled' ||
      row.sentiment_band === 'endemic' ||
      row.sentiment_band === 'outbreak'
        ? row.sentiment_band
        : null,
    bridge: row.bridge === true || row.bridge === 1 || row.bridge === '1',
    lore_score: Number(row.lore_score) || 0,
    lore_type: row.lore_type == null ? null : String(row.lore_type),
    coin_hook: row.coin_hook == null ? null : String(row.coin_hook),
    created_at: String(row.created_at ?? row.updated_at),
    updated_at: String(row.updated_at),
  }
}

export function mapSettings(row: Record<string, unknown>): LifecycleSettings {
  return {
    id: 1,
    ath_multiple: Number(row.ath_multiple) || 2,
    dust_drawdown_pct: Number(row.dust_drawdown_pct) || 90,
    dust_idle_hours: Number(row.dust_idle_hours) || 24,
    dust_max_mcap_usd: Number(row.dust_max_mcap_usd) || 1000,
    tick_interval_minutes: Number(row.tick_interval_minutes) || 15,
    updated_at: String(row.updated_at),
  }
}

export function mapMatchExample(row: Record<string, unknown>): MatchExample {
  return {
    id: String(row.id),
    label: (row.label === 'bad' ? 'bad' : 'good') as MatchExampleLabel,
    lore_text: String(row.lore_text ?? ''),
    coin_symbol: String(row.coin_symbol ?? ''),
    coin_name: String(row.coin_name ?? ''),
    coin_address: row.coin_address == null ? null : String(row.coin_address),
    understanding:
      row.understanding == null ? null : String(row.understanding),
    note: row.note == null ? null : String(row.note),
    created_at: String(row.created_at ?? new Date().toISOString()),
  }
}

export function mapMatchRule(row: Record<string, unknown>): MatchRule {
  const kindRaw = String(row.kind ?? '')
  const kind =
    kindRaw === 'negative' || kindRaw === 'boost' ? kindRaw : 'positive'
  return {
    id: String(row.id),
    kind,
    phrase: String(row.phrase ?? ''),
    coin_symbol: String(row.coin_symbol ?? ''),
    coin_name: String(row.coin_name ?? ''),
    coin_address: row.coin_address == null ? null : String(row.coin_address),
    rationale: String(row.rationale ?? ''),
    active: Number(row.active) !== 0,
    phrase_hash: row.phrase_hash == null ? null : String(row.phrase_hash),
    created_at: String(row.created_at ?? new Date().toISOString()),
    updated_at: String(row.updated_at ?? row.created_at ?? new Date().toISOString()),
    created_by: row.created_by == null ? null : String(row.created_by),
  }
}
