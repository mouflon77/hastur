/// <reference types="@cloudflare/workers-types" />

declare namespace Cloudflare {
  interface Env {
    DB: D1Database
    APP_NAME: string
    ALCHEMY_API_KEY?: string
    GEMINI_API_KEY?: string
    GEMINI_MODEL?: string
    X_BEARER_TOKEN?: string
    YOUTUBE_API_KEY?: string
    XAI_API_KEY?: string
    XAI_MODEL?: string
    RAPIDAPI_KEY?: string
    RAPIDAPI_TIKTOK_HOSTS?: string
    RAPIDAPI_TIKTOK_HOST?: string
    RAPIDAPI_TIKTOK_SKIP?: string
    SUPER_ADMIN_EMAIL?: string
    ADMIN_PASSWORD?: string
    ADMIN_SESSION_SECRET?: string
    RESEND_API_KEY?: string
    RESEND_FROM?: string
    JUPITER_API_KEY?: string
    VITE_WALLETCONNECT_PROJECT_ID?: string
    WALLETCONNECT_PROJECT_ID?: string
    SWAP_PLATFORM_FEE_BPS?: string
    SWAP_FEE_ACCOUNT_WSOL?: string
    SWAP_FEE_ACCOUNT_USDC?: string
    SWAP_TREASURY_OWNER?: string
    COINGECKO_API_KEY?: string
    PRICE_PRIMARY_COINGECKO?: string
    COINGECKO_VALID_UNTIL?: string
    VAPID_PUBLIC_KEY?: string
    VAPID_PRIVATE_KEY?: string
    VAPID_SUBJECT?: string
  }
}

interface Env extends Cloudflare.Env {}
