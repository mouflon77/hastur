export type Category = 'social' | 'news' | 'sports'
export type NarrativeStage = 'early' | 'forming' | 'accelerating'
export type LifecycleStage = 'launched' | 'graduated' | 'ath' | 'dust'
export type Venue = 'pumpfun' | 'pons'
export type SignalSource = 'x' | 'youtube' | 'news' | 'sports' | 'tiktok'

export type Launch = {
  id: string
  venue: Venue
  chain: string
  address: string
  name: string
  symbol: string
  uri: string | null
  lifecycle_stage: LifecycleStage
  launched_at: string
  graduated_at: string | null
  ath_usd: number | null
  ath_at: string | null
  dust_at: string | null
  first_price_usd: number | null
  final_price_usd: number | null
  final_mcap_usd: number | null
}

export type Signal = {
  id: string
  source: SignalSource
  source_id: string
  body: string
  url: string | null
  entities: string[]
  engagement: number
  occurred_at: string
}

export type Narrative = {
  id: string
  slug: string
  title: string
  thesis: string
  category: Category
  stage: NarrativeStage
  attention: number
  gap: number
  velocity: number
  lore_score?: number
  lore_type?: string | null
  coin_hook?: string | null
  /** First time this narrative was indexed. */
  created_at: string
  /** Last rematch / score sync. */
  updated_at: string
}

export type NarrativeCard = Narrative & {
  launches: Array<Launch & { pinned?: boolean }>
  sources: SignalSource[]
  /** Per-source live vs sample (demo-*) provenance for Feed badges/filters. */
  source_meta: Array<{ source: SignalSource; live: boolean }>
}

export type CoinRow = Launch & {
  narratives: Array<{ id: string; title: string; score: number }>
}

export type FeedItem = Signal & {
  launches: Launch[]
  narrative_title: string | null
}

export type LifecycleSettings = {
  id: number
  ath_multiple: number
  dust_drawdown_pct: number
  dust_idle_hours: number
  dust_max_mcap_usd: number
  tick_interval_minutes: number
  updated_at: string
}

export type MatchExampleLabel = 'good' | 'bad'

export type MatchExample = {
  id: string
  label: MatchExampleLabel
  lore_text: string
  coin_symbol: string
  coin_name: string
  coin_address: string | null
  /** Operator-approved one-liner of how the matcher should understand the link. */
  understanding: string | null
  note: string | null
  created_at: string
}

export type MatchBrain = {
  prompt: string
  min_score: number
  use_gemini: boolean
  examples: MatchExample[]
  updated_at: string
}

export type RawSignal = {
  source: SignalSource
  source_id: string
  body: string
  url?: string | null
  entities?: string[]
  engagement?: number
  occurred_at: string
}

export type RawLaunch = {
  venue: Venue
  chain: string
  address: string
  name: string
  symbol: string
  uri?: string | null
  launched_at: string
  lifecycle_stage?: LifecycleStage
}
