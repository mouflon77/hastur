# hastur — Pulse + Outbreak Desk

Attention intelligence for viral topics and memecoins, with related **pump.fun** (Solana) and **Pons** (Robinhood Chain) launches via Alchemy. Indexed in **Cloudflare D1**. Hosted on Cloudflare Workers.

Surfaces: **Pulse**, **Outbreak Desk** (CoinGecko top-30 + traction), **Account** (wallet holdings / PnL), **Settings** / admin (including Treasury). Members sign in; Desk buy/sell routes through Jupiter with a platform fee into Hastur fee ATAs.

See [SECURITY.md](./SECURITY.md) before making this repository public.

## Stack

| Layer | Choice |
| --- | --- |
| App | TanStack Start (file routes + `createServerFn`) |
| UI | Tailwind v4 + Hastur tokens |
| Index | Cloudflare D1 (SQLite) — in-memory fallback when unbound |
| Chain | Alchemy (Solana + Robinhood) |
| Host | Cloudflare Workers (`wrangler` + `@cloudflare/vite-plugin`) |

## Local run

```bash
cp .env.example .env
npm install
npm run db:migrate:local   # apply D1 schema to local SQLite
npm run dev
```

Open [http://localhost:4717](http://localhost:4717).

Missing API keys are fine: adapters return empty (no demo/sample fill). Without a local D1 migrate, the app still runs on the in-memory store.

### Env (secrets / API keys)

| Variable | Purpose | Required for |
| --- | --- | --- |
| `ALCHEMY_API_KEY` | Solana + Robinhood RPC / prices | Live coin launches |
| `X_BEARER_TOKEN` | X API v2 **Recent Search** (Basic+ paid) | Live X posts |
| `YOUTUBE_API_KEY` | YouTube Data API v3 mostPopular | Live YouTube trending |
| `XAI_API_KEY` | xAI Grok discovery (search strategies) | Smarter X queries |
| `XAI_MODEL` | Optional Grok model override | Default `grok-2-latest` |
| — | Google News RSS (no key) | Live news |
| `GEMINI_API_KEY` | Match Lab AI | Optional match assist |
| `RAPIDAPI_KEY` | Admin TikTok host probe only | Not product ingest |
| `SUPER_ADMIN_EMAIL` | Bootstrap super admin | Settings |
| `ADMIN_PASSWORD` | Shared admin login password | Settings |
| `ADMIN_SESSION_SECRET` | Optional cookie HMAC secret | Settings |

D1 needs **no** URL or API key in `.env` — the `DB` binding comes from `wrangler.toml`.

## Cloudflare setup (do this once)

### 1. Login

```bash
npx wrangler login
```

### 2. Create the D1 database

```bash
npx wrangler d1 create hastur-db
```

Copy the printed `database_id` UUID into `wrangler.toml` (replace the placeholder `00000000-0000-0000-0000-000000000001`):

```toml
[[d1_databases]]
binding = "DB"
database_name = "hastur-db"
database_id = "<paste-uuid-here>"
migrations_dir = "migrations"
```

### 3. Apply schema

```bash
# local (dev)
npm run db:migrate:local

# remote (production D1)
npm run db:migrate:remote
```

Schema source: `migrations/0001_init.sql` (signals, narratives, launches + lifecycle, ticks, settings, join tables, match_brain / match_examples, engagement ticks, pinned links).

### 4. Put Worker secrets

```bash
npx wrangler secret put ALCHEMY_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put X_BEARER_TOKEN
npx wrangler secret put YOUTUBE_API_KEY
npx wrangler secret put XAI_API_KEY
npx wrangler secret put RAPIDAPI_KEY
# optional:
# npx wrangler secret put XAI_MODEL
# npx wrangler secret put RAPIDAPI_TIKTOK_HOSTS
# npx wrangler secret put GEMINI_MODEL   # default gemini-3.5-flash-lite
npx wrangler secret put SUPER_ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD
# npx wrangler secret put ADMIN_SESSION_SECRET
npx wrangler secret put JUPITER_API_KEY
npx wrangler secret put COINGECKO_API_KEY
npx wrangler secret put RESEND_API_KEY
# npx wrangler secret put VAPID_PRIVATE_KEY
```

Desk fee ATAs + treasury **owner pubkey** go in `wrangler.toml` `[vars]` (public). Never store the treasury seed in git or Worker secrets.

### 5. Deploy

```bash
npm run deploy
```

Cron in `wrangler.toml` (free-tier safe — **one** expression):
- every 5 minutes — rotates agents in-process: news → youtube → x → chain; Grok every ~3h

Locally, Pulse open-tab ticks still refresh mentions/chain while the page is open. Settings → Agents → Run now for manual passes.

Test cron locally (with `npm run dev`):

```bash
curl "http://localhost:4717/cdn-cgi/local/scheduled?cron=*/5+*+*+*+*"
```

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

## Folder map

- `src/routes` — Pulse / Feed / Settings / Match Lab
- `src/server` — Worker entry + thin server functions
- `src/modules/ingest|chain|index` — writes
- `src/data` — D1 + memory reads
- `migrations` — D1 schema (Wrangler migrations)
