import type { RawLaunch, RawSignal } from '#/data/types'

/** Demo signals tuned for lore gate (safe, shareable, coinable).
 *  Linked launches below are PLACEHOLDERS — not live mints. */
export function demoSignals(): RawSignal[] {
  const now = Date.now()
  return [
    {
      source: 'x',
      source_id: 'demo-x-1',
      body: 'How are "DCA Warriors" doing this bear? Relatable CT lore — tiny account but the phrase is sticky.',
      url: 'https://x.com',
      entities: ['DCA', 'Warriors', 'bear'],
      engagement: 1800,
      occurred_at: new Date(now - 4 * 60_000).toISOString(),
    },
    {
      source: 'tiktok',
      source_id: 'demo-tt-1',
      body: 'Cute capybara named "Gonta" went viral again — funny, wholesome, clear character people would tokenize.',
      url: null,
      entities: ['Gonta', 'capybara', 'viral'],
      engagement: 9200,
      occurred_at: new Date(now - 11 * 60_000).toISOString(),
    },
    {
      source: 'x',
      source_id: 'demo-x-2',
      body: 'Unhinged "Aura Farmer" meme clip — controversial, quick to get, already spawning reply derivatives.',
      url: 'https://x.com',
      entities: ['Aura', 'Farmer', 'meme'],
      engagement: 3400,
      occurred_at: new Date(now - 18 * 60_000).toISOString(),
    },
    {
      source: 'tiktok',
      source_id: 'demo-tt-2',
      body: 'Local-first AI tool called "Pocket Brain" is useful and spreading in builder Discords — clear product lore.',
      url: null,
      entities: ['Pocket', 'Brain', 'ai', 'tool'],
      engagement: 2100,
      occurred_at: new Date(now - 26 * 60_000).toISOString(),
    },
    {
      source: 'sports',
      source_id: 'demo-sports-1',
      body: 'F1 team radio turns into the chant "Box Box Baby" — funny, cultural, easy coin phrase.',
      url: 'https://www.espn.com',
      entities: ['Box', 'Baby', 'F1', 'meme'],
      engagement: 4500,
      occurred_at: new Date(now - 33 * 60_000).toISOString(),
    },
    {
      source: 'x',
      source_id: 'demo-x-3',
      body: 'Old 2019 frog meme rediscovered overnight — throwback energy, fresh attention building again.',
      url: 'https://x.com',
      entities: ['frog', 'meme', 'rediscover'],
      engagement: 2700,
      occurred_at: new Date(now - 41 * 60_000).toISOString(),
    },
    // Should be blocked by lore gate (never surfaces on Feed)
    {
      source: 'news',
      source_id: 'demo-blocked-1',
      body: 'Breaking: shooting reported downtown as authorities respond to the massacre.',
      url: 'https://news.google.com',
      entities: ['shooting', 'breaking'],
      engagement: 99000,
      occurred_at: new Date(now - 5 * 60_000).toISOString(),
    },
  ]
}

/** Placeholder launches for UI when Alchemy returned nothing.
 *  Addresses contain "Demo" and must never be charted as live. */
export function demoLaunches(): RawLaunch[] {
  const now = Date.now()
  return [
    {
      venue: 'pumpfun',
      chain: 'solana',
      address: 'DcaDemoMint1111111111111111111111111111111',
      name: 'DCA Warriors',
      symbol: 'DCAW',
      uri: null,
      launched_at: new Date(now - 2 * 3600_000).toISOString(),
      lifecycle_stage: 'launched',
    },
    {
      venue: 'pons',
      chain: 'robinhood',
      address: '0xGontaDemo00000000000000000000000000000001',
      name: 'Gonta',
      symbol: 'GONTA',
      uri: null,
      launched_at: new Date(now - 5 * 3600_000).toISOString(),
      lifecycle_stage: 'ath',
    },
    {
      venue: 'pumpfun',
      chain: 'solana',
      address: 'AuraDemoMint222222222222222222222222222222',
      name: 'Aura Farmer',
      symbol: 'AURA',
      uri: null,
      launched_at: new Date(now - 8 * 3600_000).toISOString(),
      lifecycle_stage: 'graduated',
    },
  ]
}
