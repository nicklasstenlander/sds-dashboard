// Shopify-cache för CORE. Cron hämtar ordrar/produkter, whitelistar fält och
// skriver KV. GET kräver Supabase-JWT och rollen admin, teacher eller receptionist.

const CACHE_KEY = "shopify:data:v1";
const STAFF_ROLES = ["admin", "teacher", "receptionist"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHOPIFY_API_VERSION = "2024-10";
const SHOPIFY_PAGE_LIMIT = 250;
const DEFAULT_SHOP = "sollentuna-dans-scenskola.myshopify.com";
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;
const ALLOWED_ORIGINS = [
  "https://core.sollentunadansochscenskola.se",
  "https://sds-core.pages.dev",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

let jwksCache = { keys: null, cachedAt: 0, url: "" };

export function resetJwksCache() {
  jwksCache = { keys: null, cachedAt: 0, url: "" };
}

export function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && url.hostname.endsWith(".sds-core.pages.dev");
  } catch {
    return false;
  }
}

export function corsHeadersFor(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
    "Cache-Control": "no-store",
  };
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export function sanitizeOrder(order) {
  if (!order || typeof order !== "object") return null;
  if (typeof order.id !== "number" || !Number.isFinite(order.id)) return null;
  const lineItems = Array.isArray(order.line_items) ? order.line_items : [];
  return {
    id: order.id,
    created_at: typeof order.created_at === "string" ? order.created_at : "",
    total_price: order.total_price == null ? "0" : String(order.total_price),
    financial_status: typeof order.financial_status === "string" ? order.financial_status : "",
    line_items: lineItems.map(sanitizeLineItem).filter(Boolean),
  };
}

function sanitizeLineItem(item) {
  if (!item || typeof item !== "object") return null;
  return {
    product_id: typeof item.product_id === "number" ? item.product_id : null,
    title: typeof item.title === "string" ? item.title : "",
    quantity: typeof item.quantity === "number" ? item.quantity : 0,
    price: item.price == null ? "0" : String(item.price),
  };
}

export function sanitizeProduct(product) {
  if (!product || typeof product !== "object") return null;
  if (typeof product.id !== "number" || !Number.isFinite(product.id)) return null;
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const imageSrc = product.image && typeof product.image.src === "string" ? product.image.src : null;
  return {
    id: product.id,
    title: typeof product.title === "string" ? product.title : "",
    variants: variants.map((variant) => ({
      price: variant && variant.price != null ? String(variant.price) : "0",
    })),
    ...(imageSrc ? { image: { src: imageSrc } } : {}),
  };
}

export function buildCachePayload(orders, products, updatedAt = new Date().toISOString()) {
  if (!Array.isArray(orders) || !Array.isArray(products)) {
    throw new Error("partial_shopify_payload");
  }
  return {
    updatedAt,
    orders: orders.map(sanitizeOrder).filter(Boolean),
    products: products.map(sanitizeProduct).filter(Boolean),
  };
}

export function isEmptyPayload(payload) {
  return !payload || (payload.orders.length === 0 && payload.products.length === 0);
}

export function payloadContainsForbiddenFields(payload) {
  const text = JSON.stringify(payload);
  return /"(?:token|cart_token|checkout_token|email|phone|contact_email|browser_ip|customer|billing_address|shipping_address|note)"\s*:/.test(text);
}

function json(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

function logError(message, extra) {
  console.error(JSON.stringify({ level: "error", message, ...extra }));
}

function logInfo(message, extra) {
  console.log(JSON.stringify({ level: "info", message, ...extra }));
}

function shopifyAuthHeaders(env) {
  if (env.SHOPIFY_ACCESS_TOKEN) {
    return {
      "X-Shopify-Access-Token": env.SHOPIFY_ACCESS_TOKEN,
      "Content-Type": "application/json",
    };
  }
  if (env.SHOPIFY_CLIENT_ID && env.SHOPIFY_SECRET) {
    const basic = btoa(`${env.SHOPIFY_CLIENT_ID}:${env.SHOPIFY_SECRET}`);
    return {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/json",
    };
  }
  return null;
}

async function shopifyGet(env, endpoint) {
  const headers = shopifyAuthHeaders(env);
  if (!headers) throw new Error("shopify_credentials_missing");
  const shop = env.SHOPIFY_SHOP || DEFAULT_SHOP;
  const url = `https://${shop}/admin/api/${SHOPIFY_API_VERSION}/${endpoint}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`shopify_http_${res.status}`);
  }
  return res.json();
}

export async function fetchShopifySnapshot(env) {
  const [ordersBody, productsBody] = await Promise.all([
    shopifyGet(env, `orders.json?status=any&limit=${SHOPIFY_PAGE_LIMIT}`),
    shopifyGet(env, `products.json?limit=${SHOPIFY_PAGE_LIMIT}`),
  ]);
  if (!ordersBody || !Array.isArray(ordersBody.orders)) {
    throw new Error("partial_orders_payload");
  }
  if (!productsBody || !Array.isArray(productsBody.products)) {
    throw new Error("partial_products_payload");
  }
  return buildCachePayload(ordersBody.orders, productsBody.products);
}

export async function refreshShopifyCache(env) {
  let previousRaw = null;
  try {
    previousRaw = await env.SHOPIFY_CACHE.get(CACHE_KEY);
  } catch (err) {
    logError("kv_read_failed", { error: err instanceof Error ? err.message : String(err) });
  }

  try {
    const payload = await fetchShopifySnapshot(env);
    if (payloadContainsForbiddenFields(payload)) {
      throw new Error("whitelist_failed");
    }
    if (isEmptyPayload(payload) && previousRaw) {
      logError("shopify_empty_payload_kept_previous", {
        orders: payload.orders.length,
        products: payload.products.length,
      });
      return { wrote: false, reason: "empty_payload" };
    }
    await env.SHOPIFY_CACHE.put(CACHE_KEY, JSON.stringify(payload));
    logInfo("shopify_cache_updated", {
      orders: payload.orders.length,
      products: payload.products.length,
      updatedAt: payload.updatedAt,
    });
    return { wrote: true, payload };
  } catch (err) {
    logError("shopify_refresh_failed_kept_previous", {
      error: err instanceof Error ? err.message : String(err),
      hadPrevious: Boolean(previousRaw),
    });
    return { wrote: false, reason: "fetch_failed" };
  }
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(str.length + ((4 - (str.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function jwksUrl(env) {
  const base = (env.SUPABASE_URL || "").replace(/\/$/, "");
  if (!base) throw new Error("supabase_url_missing");
  return `${base}/auth/v1/.well-known/jwks.json`;
}

async function fetchJwks(env) {
  const url = jwksUrl(env);
  const now = Date.now();
  if (jwksCache.keys && jwksCache.url === url && now - jwksCache.cachedAt < JWKS_CACHE_TTL_MS) {
    return jwksCache.keys;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error("jwks_http_" + res.status);
  const body = await res.json();
  const keys = Array.isArray(body.keys) ? body.keys : [];
  jwksCache = { keys, cachedAt: now, url };
  return keys;
}

export async function verifySupabaseJwt(request, env) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const parts = match[1].split(".");
  if (parts.length !== 3) return false;
  const [headerB64, payloadB64, signatureB64] = parts;
  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
    if (header.alg !== "ES256") return false;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
    if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) return false;
    const keys = await fetchJwks(env);
    const jwk = keys.find((key) => key.kid === header.kid);
    if (!jwk) return false;
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      cryptoKey,
      base64UrlDecode(signatureB64),
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
  } catch (err) {
    logError("jwt_verify_failed", { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

export function extractJwtSub(request) {
  const match = (request.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const parts = match[1].split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

async function resolveCoreUserRole(userId, request, env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw new Error("role_lookup_not_configured");
  }
  const userToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const res = await fetch(
    `${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/user_profiles?id=eq.${userId}&select=role`,
    { headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${userToken}` } },
  );
  if (!res.ok) throw new Error("role_lookup_http_" + res.status);
  const rows = await res.json();
  return rows[0]?.role ?? null;
}

async function requireStaff(request, env, corsHeaders) {
  const authed = await verifySupabaseJwt(request, env);
  if (!authed) return json({ error: "unauthorized" }, 401, corsHeaders);
  const sub = extractJwtSub(request);
  if (!sub || !UUID_RE.test(sub)) return json({ error: "forbidden" }, 403, corsHeaders);
  let role;
  try {
    role = await resolveCoreUserRole(sub, request, env);
  } catch (err) {
    logError("role_lookup_failed", { error: err instanceof Error ? err.message : String(err) });
    return json({ error: "role_lookup_failed" }, 503, corsHeaders);
  }
  if (!STAFF_ROLES.includes(role)) return json({ error: "forbidden" }, 403, corsHeaders);
  return { userId: sub, role };
}

async function readCachedPayload(env) {
  const raw = await env.SHOPIFY_CACHE.get(CACHE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.orders) || !Array.isArray(parsed.products)) return null;
    return parsed;
  } catch (err) {
    logError("kv_parse_failed", { error: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

export default {
  async fetch(request, env) {
    const corsHeaders = corsHeadersFor(request);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (request.method !== "GET") {
      return json({ error: "method_not_allowed" }, 405, corsHeaders);
    }

    const staff = await requireStaff(request, env, corsHeaders);
    if (staff instanceof Response) return staff;

    try {
      const payload = await readCachedPayload(env);
      if (!payload) return json({ error: "cache_empty" }, 503, corsHeaders);
      return json(payload, 200, corsHeaders);
    } catch (err) {
      logError("cache_read_failed", { error: err instanceof Error ? err.message : String(err) });
      return json({ error: "cache_unavailable" }, 503, corsHeaders);
    }
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(refreshShopifyCache(env));
  },
};
