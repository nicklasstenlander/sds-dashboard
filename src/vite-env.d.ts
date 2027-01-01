/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SENTRY_DSN?: string
  readonly VITE_SENTRY_RELEASE?: string
  readonly VITE_SHOPIFY_CACHE_URL?: string
}

declare const __SENTRY_RELEASE__: string
