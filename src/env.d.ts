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
  }
}

interface Env extends Cloudflare.Env {}
