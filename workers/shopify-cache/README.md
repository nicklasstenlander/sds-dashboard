# sds-shopify-cache

Cloudflare Worker that refreshes CORE shop data from Shopify every 15 minutes and serves a field-whitelisted JSON payload to logged-in staff.

This pull request does **not** deploy the Worker. After merge to `main`, `.github/workflows/shopify-cache.yml` deploys it. `workflow_dispatch` can redeploy the same Worker later.

## URL

`wrangler.jsonc` sets `"name": "sds-shopify-cache"` and `"workers_dev": true`.

The account workers.dev subdomain, read from `GET /accounts/{account_id}/workers/subdomain`, is `nicklas-stenlander`. After the first deploy the Worker URL is:

```
https://sds-shopify-cache.nicklas-stenlander.workers.dev
```

The script does not exist on the account yet.

## What it stores

KV namespace `sds-shopify-cache-SHOPIFY_CACHE` (`95253ce9cf09423992b963d2aea1414e`), key `shopify:data:v1`:

```json
{
  "updatedAt": "ISO-8601",
  "orders": [
    {
      "id": 1,
      "created_at": "ISO-8601",
      "total_price": "0.00",
      "financial_status": "paid",
      "line_items": [{ "product_id": 1, "title": "…", "quantity": 1, "price": "0.00" }]
    }
  ],
  "products": [
    { "id": 1, "title": "…", "variants": [{ "price": "0.00" }], "image": { "src": "https://…" } }
  ]
}
```

Order tokens, emails, phone numbers, addresses, notes and other unused Shopify fields are dropped before the write.

If the Shopify fetch fails, returns a partial payload, or returns empty orders **and** products while KV already has data, the previous KV value is kept and the error is logged.

If cron runs before Shopify secrets exist, the refresh throws `shopify_credentials_missing`, writes nothing, and leaves KV empty. `GET /` then returns `503` `{ "error": "cache_empty" }`.

## HTTP

`GET /` with `Authorization: Bearer <Supabase access token>`.

- Missing/invalid JWT → `401`
- Valid JWT whose `user_profiles.role` is not `admin`, `teacher` or `receptionist` → `403`
- Empty cache → `503` `{ "error": "cache_empty" }`
- `OPTIONS` is handled for CORS

Allowed browser origins: `https://core.sollentunadansochscenskola.se`, `https://sds-core.pages.dev`, `https://*.sds-core.pages.dev`, and local Vite (`localhost` / `127.0.0.1` on port 5173). Native iOS requests send no `Origin` header.

## Secrets and vars

Worker secrets cannot be attached until the script exists. Deploy first, then set secrets. Do not commit values.

| Name | Kind | Required | Purpose |
| --- | --- | --- | --- |
| `SHOPIFY_ACCESS_TOKEN` | secret | yes, unless client credentials are used | Shopify Admin API token |
| `SHOPIFY_CLIENT_ID` | secret | only without access token | Shopify app client id |
| `SHOPIFY_SECRET` | secret | only without access token | Shopify app client secret |
| `SUPABASE_ANON_KEY` | secret | yes | Role lookup in `user_profiles` with the caller's JWT |
| `SUPABASE_URL` | var | yes | Already set in `wrangler.jsonc` to the CORE Supabase project |
| `SHOPIFY_SHOP` | var | no | Defaults to `sollentuna-dans-scenskola.myshopify.com` |

GitHub Actions deploy uses repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs **Account → Workers Scripts → Edit** and **Account → Workers KV Storage → Edit** in addition to the existing Pages permission.

The web app reads the Worker URL from Vite env `VITE_SHOPIFY_CACHE_URL` (public URL, not a secret). Production Pages deploys fail on `main` if that value is missing.

## First deploy order

KV already exists. Do not create it again.

1. Merge this PR to `main`. The Worker workflow deploys `sds-shopify-cache` with the KV binding. The Pages workflow will fail on `main` until `VITE_SHOPIFY_CACHE_URL` is set.
2. Put Worker secrets, which requires the script from step 1:

```bash
npx wrangler secret put SHOPIFY_ACCESS_TOKEN --config workers/shopify-cache/wrangler.jsonc
npx wrangler secret put SUPABASE_ANON_KEY --config workers/shopify-cache/wrangler.jsonc
```

3. Wait for the next `*/15` cron, or leave it until that run. `workflow_dispatch` redeploys code; it does not fill KV by itself.
4. Set GitHub Actions secret `VITE_SHOPIFY_CACHE_URL` to `https://sds-shopify-cache.nicklas-stenlander.workers.dev`.
5. Re-run **Deploy to Cloudflare Pages** on `main` so the Core bundle includes that URL.
6. Point the iOS app at the same URL with the staff `Authorization` header.
7. Turn off GitHub Pages, or make the repo private, to remove the leftover `shopify.json` on `nicklasstenlander.github.io`.

`wrangler secret put` is the wrong first step: the Worker does not exist yet, and this task does not deploy it from a laptop.

## Tests

```bash
node --test workers/shopify-cache/worker.test.mjs
```
