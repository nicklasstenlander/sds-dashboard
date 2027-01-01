# sds-shopify-cache

Cloudflare Worker that refreshes CORE shop data from Shopify every 15 minutes and serves a field-whitelisted JSON payload to logged-in staff.

The Worker is **not** deployed by this pull request. Nicklas creates the KV namespace, fills in the placeholder id, sets secrets, and deploys.

## What it stores

KV key `shopify:data:v1`:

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

## HTTP

`GET /` with `Authorization: Bearer <Supabase access token>`.

- Missing/invalid JWT → `401`
- Valid JWT whose `user_profiles.role` is not `admin`, `teacher` or `receptionist` → `403`
- Empty cache → `503` `{ "error": "cache_empty" }`
- `OPTIONS` is handled for CORS

Allowed browser origins: `https://core.sollentunadansochscenskola.se`, `https://sds-core.pages.dev`, `https://*.sds-core.pages.dev`, and local Vite (`localhost` / `127.0.0.1` on port 5173). Native iOS requests send no `Origin` header.

## Secrets and vars

Set these on the Worker (dashboard or `wrangler secret put`). Do not commit values.

| Name | Kind | Required | Purpose |
| --- | --- | --- | --- |
| `SHOPIFY_ACCESS_TOKEN` | secret | yes, unless client credentials are used | Shopify Admin API token |
| `SHOPIFY_CLIENT_ID` | secret | only without access token | Shopify app client id |
| `SHOPIFY_SECRET` | secret | only without access token | Shopify app client secret |
| `SUPABASE_ANON_KEY` | secret | yes | Role lookup in `user_profiles` with the caller's JWT |
| `SUPABASE_URL` | var | yes | Already set in `wrangler.jsonc` to the CORE Supabase project |
| `SHOPIFY_SHOP` | var | no | Defaults to `sollentuna-dans-scenskola.myshopify.com` |

GitHub Actions deploy uses repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The token needs **Account → Workers Scripts → Edit** and **Account → Workers KV Storage → Edit** in addition to the existing Pages permission.

The web app reads the Worker URL from Vite env `VITE_SHOPIFY_CACHE_URL` (public URL, not a secret).

## Create KV and deploy

From the repo root, after `npm ci`:

```bash
npx wrangler kv namespace create SHOPIFY_CACHE --config workers/shopify-cache/wrangler.jsonc
```

Copy the printed namespace id into `workers/shopify-cache/wrangler.jsonc`, replacing `REPLACE_WITH_KV_NAMESPACE_ID`.

```bash
npx wrangler secret put SHOPIFY_ACCESS_TOKEN --config workers/shopify-cache/wrangler.jsonc
npx wrangler secret put SUPABASE_ANON_KEY --config workers/shopify-cache/wrangler.jsonc
# Optional alternative to SHOPIFY_ACCESS_TOKEN:
# npx wrangler secret put SHOPIFY_CLIENT_ID --config workers/shopify-cache/wrangler.jsonc
# npx wrangler secret put SHOPIFY_SECRET --config workers/shopify-cache/wrangler.jsonc

npx wrangler deploy --config workers/shopify-cache/wrangler.jsonc
```

Then set GitHub Actions secret `VITE_SHOPIFY_CACHE_URL` to the deployed Worker URL (for example `https://sds-shopify-cache.<subdomain>.workers.dev`) and rebuild Core.

The account cron limit is 5. This Worker uses **one** trigger (`*/15 * * * *`). `sds-cogwork-proxy` already uses three.

## Tests

```bash
node --test workers/shopify-cache/worker.test.mjs
```
