# hastur — Pulse + Feed

Attention intelligence for viral topics, with related **pump.fun** (Solana) and **Pons** (Robinhood Chain) launches via Alchemy. Indexed in **Cloudflare D1**. Hosted on Cloudflare Workers.

Surfaces: **Pulse**, **Feed**, **Settings**, **Match Lab**. No login, wallets, or trading.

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

Missing API keys are fine: adapters return empty and **Refresh** loads demo signals/launches so Preview still works. Without a local D1 migrate, the app still runs on the in-memory store.

### Env (secrets / API keys)

| Variable | Purpose |
| --- | --- |
| `ALCHEMY_API_KEY` | Solana + Robinhood RPC / prices |
| `GEMINI_API_KEY` | Match Lab AI |
| `X_BEARER_TOKEN` | X API v2 recent search |
| `RAPIDAPI_KEY` | Admin Settings host probe only (not product ingest) |
| `SUPER_ADMIN_EMAIL` | Bootstrap super admin (Settings allowlist) |
| `ADMIN_PASSWORD` | Shared admin login password |
| `ADMIN_SESSION_SECRET` | Optional cookie HMAC secret |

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
npx wrangler secret put RAPIDAPI_KEY
# optional:
# npx wrangler secret put RAPIDAPI_TIKTOK_HOSTS
# npx wrangler secret put GEMINI_MODEL
npx wrangler secret put SUPER_ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD
# npx wrangler secret put ADMIN_SESSION_SECRET
```

### 5. Deploy

```bash
npm run deploy
```

Cron in `wrangler.toml`:
- `*/5` — social mention pass (no Alchemy)
- `*/15` — Alchemy chain pass (pump.fun + Pons ingest + lifecycle prices / ATH / dust)

Locally, Feed runs the same cadences while the page is open. Settings → **Run chain pass now** triggers Alchemy on demand.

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
