# hastur — Pulse + Feed

Attention intelligence for viral topics, with related **pump.fun** (Solana) and **Pons** (Robinhood Chain) launches via Alchemy. Indexed in Supabase. Hosted on Cloudflare.

Surfaces: **Pulse**, **Feed**, **Settings**. No login, wallets, or trading.

## Stack

| Layer | Choice |
| --- | --- |
| App | TanStack Start (file routes + `createServerFn`) |
| UI | Tailwind v4 + Hastur tokens |
| Index | Supabase Postgres (or in-memory fallback) |
| Chain | Alchemy (Solana + Robinhood) |
| Host | Cloudflare Workers (`wrangler`) |

## Local run

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open [http://localhost:4717](http://localhost:4717).

Missing API keys are fine: adapters return empty and **Refresh** loads demo signals/launches so Preview still works.

### Env

| Variable | Purpose |
| --- | --- |
| `ALCHEMY_API_KEY` | Solana + Robinhood RPC / prices |
| `X_BEARER_TOKEN` | X API v2 recent search |
| `RAPIDAPI_KEY` | Shared RapidAPI key |
| `RAPIDAPI_TIKTOK_HOSTS` | TikTok hosts (default: Creative Center only) |
| `RAPIDAPI_TIKTOK_HOST` | Legacy single host if `HOSTS` unset |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Public read (optional client) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server writes |

## Supabase

```bash
# create project, then apply migration
supabase db push
# or paste supabase/migrations/0001_init.sql in the SQL editor
```

Tables: `signals`, `narratives`, `launches` (lifecycle tombstone), `launch_ticks` (pruned on dust), `lifecycle_settings`, join tables.

## Alchemy scope

Launches are **not** market-wide search. We only index:

- pump.fun program `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P` (`Create`)
- Pons factories V1 + V2 `TokenLaunched` on Robinhood `4663`

Then match name/symbol/keywords locally into narratives.

## Lifecycle

`Launched → Graduated → ATH → Dust`

- Dust chips stay on Pulse/Feed (badged).
- Dust does **not** count as live saturation for Gap.
- On Dust: freeze tombstone analytics, **delete** `launch_ticks`.
- Thresholds live on **Settings** (`lifecycle_settings`). Next lifecycle pass applies them.

## Deploy

```bash
npx wrangler deploy
# secrets
npx wrangler secret put ALCHEMY_API_KEY
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
# …
```

Cron in `wrangler.toml`:
- `*/5` — social mention pass (no Alchemy)
- `*/15` — Alchemy chain pass (pump.fun + Pons ingest + lifecycle prices / ATH / dust)

Locally, Feed runs the same cadences while the page is open. Settings → **Run chain pass now** triggers Alchemy on demand.

Schema deploy stays separate: `supabase db push`.

## Folder map

- `src/routes` — Pulse / Feed / Settings pages
- `src/server` — thin server functions
- `src/modules/ingest|chain|index` — writes
- `src/data` — Supabase + memory reads
- `supabase/migrations` — only schema source
