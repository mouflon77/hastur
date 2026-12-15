# Security & public-repo checklist

## Never commit

| Item | Where it lives |
| --- | --- |
| API keys (Alchemy, Jupiter, CoinGecko, X, YouTube, xAI, Gemini, Resend, RapidAPI) | `.env` locally · `wrangler secret` in prod |
| `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `SUPER_ADMIN_EMAIL` | Worker secrets |
| `VAPID_PRIVATE_KEY` | Worker secret (public key may be in `wrangler.toml`) |
| Treasury **seed / private key** | Offline only (e.g. dedicated Phantom) — **never** git or Workers |
| `.env`, `.dev.vars`, keypair JSON | gitignored |

## Safe to publish

- Source under `src/`, migrations, README
- `wrangler.toml` **vars** that are already public on-chain or by design: fee ATA pubkeys, treasury **owner pubkey**, WalletConnect projectId, VAPID **public** key, Resend from-address
- `.env.example` with empty values

## Before flipping GitHub → public

1. Confirm `.env` is **not** tracked: `git ls-files .env` → empty.
2. Confirm no keypairs: `git ls-files '*keypair*' '*.pem'`.
3. Optional: rotate any key that ever lived in chat logs, screenshots, or old private forks.
4. Keep Cloudflare account + D1 remote private; the open repo does not grant DB access.
5. Prefer MIT (or hackathon-required) license — see `LICENSE`.

## Reporting

If you find a leaked secret in this repository, revoke/rotate it immediately and open a private report to the maintainers.
