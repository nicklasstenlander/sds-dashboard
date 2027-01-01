# Rollout: private repo and staff-only Shopify cache

DNS for `core.sollentunadansochscenskola.se` already points at Cloudflare Pages project `sds-core` (`sds-core.pages.dev`) as of 16:55 on 2027-01-01, with a valid certificate. GitHub Pages still deploys from `main` until this PR merges and removes `deploy.yml`, but the custom domain no longer uses GitHub Pages.

This document does not change DNS, GitHub settings, or Cloudflare resources.

## Current leak locations

Verified 2027-01-01 after the DNS switch:

| URL | What it serves now |
| --- | --- |
| `https://core.sollentunadansochscenskola.se/data/shopify.json` | Full dump from the last Pages production deploy |
| `https://sds-core.pages.dev/data/shopify.json` | Same Pages production file |
| `https://nicklasstenlander.github.io/sds-dashboard/data/shopify.json` | Same dump from GitHub Pages |
| `https://raw.githubusercontent.com/nicklasstenlander/sds-dashboard/HEAD/public/data/shopify.json` | Empty committed file on current `main` |

After this PR merges and Pages production rebuilds, Core and `sds-core.pages.dev` stop publishing `shopify.json`. The leftover full dump is then only on `nicklasstenlander.github.io` until GitHub Pages is turned off or the repo goes private. `raw.githubusercontent.com` stops working for that path once the file is removed from `main`, and for every path once the repo is private.

## Order after merge

1. Merge PR #74. Do not deploy the Worker by hand first.
2. `shopify-cache.yml` deploys `sds-shopify-cache` on `main`. The KV id is already `95253ce9cf09423992b963d2aea1414e`.
3. Add Worker secrets `SHOPIFY_ACCESS_TOKEN` and `SUPABASE_ANON_KEY`. Secrets need the script from step 2.
4. If cron runs before those secrets exist, it logs `shopify_credentials_missing`, writes nothing, and `GET /` returns `503`.
5. Wait for the next 15-minute cron so KV gets the first payload.
6. Set `VITE_SHOPIFY_CACHE_URL=https://sds-shopify-cache.nicklas-stenlander.workers.dev` and re-run the Pages workflow on `main`.
7. Update iOS `ShopifyService.swift`.
8. Turn off GitHub Pages or make the repo private.

`workflow_dispatch` on the Worker workflow redeploys code. It does not replace the cron refresh.
