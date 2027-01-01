# iOS: Shopify endpoint for CORE

`CORE/ShopifyService.swift` in the separate repo `iOS-SDSCORE` currently reads:

```
https://raw.githubusercontent.com/nicklasstenlander/sds-dashboard/HEAD/public/data/shopify.json
```

On `main` that committed file is currently empty (`updatedAt: null`). The full order dump is **not** in git. After this change, Shopify data is served only by the `sds-shopify-cache` Worker, and only to logged-in staff.

Nicklas updates the iOS app in Xcode. This repo does not change `iOS-SDSCORE`.

## URL

```
GET https://sds-shopify-cache.nicklas-stenlander.workers.dev/
```

That hostname follows Worker name `sds-shopify-cache`, `workers_dev: true`, and the account subdomain `nicklas-stenlander`. The Worker is not deployed until this PR is merged.

`GET /` is the only data route. There is no `/public/data/shopify.json` on this Worker.

## Required header

```
Authorization: Bearer <Supabase access token>
```

The token is the signed-in CORE user's Supabase session access token, the same JWT the iOS app already uses for other staff Worker calls.

Unauthenticated requests receive `401`. A valid login whose `user_profiles.role` is not `admin`, `teacher` or `receptionist` receives `403`.

CORS does not apply to the native app.

## Success response

`200` `application/json`:

```json
{
  "updatedAt": "2027-01-01T12:00:00.000Z",
  "orders": [
    {
      "id": 123,
      "created_at": "2026-12-31T12:00:00Z",
      "total_price": "80.00",
      "financial_status": "paid",
      "line_items": [
        { "product_id": 9, "title": "Kaffe", "quantity": 2, "price": "40.00" }
      ]
    }
  ],
  "products": [
    {
      "id": 9,
      "title": "Kaffe",
      "variants": [{ "price": "40.00" }],
      "image": { "src": "https://cdn.shopify.com/…" }
    }
  ]
}
```

`image` is omitted when the product has no image. `product_id` may be `null`.

The existing Swift `Codable` types already decode this shape (`created_at`, `total_price`, `financial_status`, `line_items`, `product_id`, `variants[].price`, `image.src`).

## Differences from the old JSON

| Old `shopify.json` | New Worker response |
| --- | --- |
| Full Shopify Admin order objects (~2.8 MB) | Whitelisted fields only |
| Included `token`, `cart_token`, `checkout_token` | Tokens removed |
| Included email, phone, addresses, customer, notes, IP | PII removed |
| Full product objects (html, images array, inventory, sku) | `id`, `title`, `variants[].price`, optional `image.src` |
| Public, no auth | Requires staff JWT |
| `updatedAt` could be `null` with empty arrays when the GitHub Action skipped Shopify | `updatedAt` is always a timestamp when cache exists; empty cache is HTTP `503` |

Keep using `JSONDecoder` with the current `CodingKeys`. No new keys are required.

## Error responses

| Status | Body | Meaning |
| --- | --- | --- |
| 401 | `{ "error": "unauthorized" }` | Missing or invalid JWT |
| 403 | `{ "error": "forbidden" }` | Role is not staff |
| 503 | `{ "error": "cache_empty" }` | Cron has not written KV yet |
| 503 | `{ "error": "role_lookup_failed" }` | Supabase role lookup failed |
| 503 | `{ "error": "cache_unavailable" }` | KV read failed |

## Current public copies of the old file

`core.sollentunadansochscenskola.se` has pointed at Cloudflare Pages (`sds-core`) since 16:55 on 2027-01-01, with a valid certificate. GitHub Pages still publishes in parallel, but the custom domain no longer points there.

Until this PR is merged and Pages production is rebuilt, the last Pages deploy can still serve `/data/shopify.json` on `sds-core.pages.dev` and on the custom domain. After that rebuild, the leftover full dump is only on GitHub Pages:

- `https://nicklasstenlander.github.io/sds-dashboard/data/shopify.json`

`https://raw.githubusercontent.com/nicklasstenlander/sds-dashboard/HEAD/public/data/shopify.json` currently returns the empty committed file. After merge that path is gone from the repo. Both leftovers disappear when GitHub Pages is turned off or the repo becomes private.
