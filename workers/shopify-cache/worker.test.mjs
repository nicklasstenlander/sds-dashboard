import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import worker, {
  buildCachePayload,
  corsHeadersFor,
  isAllowedOrigin,
  payloadContainsForbiddenFields,
  refreshShopifyCache,
  resetJwksCache,
  sanitizeOrder,
  sanitizeProduct,
} from "./worker.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const SUPABASE_URL = "https://example.supabase.co";
const KID = "test-kid";

const realFetch = globalThis.fetch;
let keyPair;
let publicJwk;

function b64url(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function signJwt(payload) {
  const header = { alg: "ES256", typ: "JWT", kid: KID };
  const h = b64url(JSON.stringify(header));
  const p = b64url(JSON.stringify(payload));
  const signature = await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    keyPair.privateKey,
    new TextEncoder().encode(`${h}.${p}`),
  );
  return `${h}.${p}.${b64url(Buffer.from(signature))}`;
}

function makeKv(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
}

function makeEnv(overrides = {}) {
  return {
    SHOPIFY_CACHE: makeKv(),
    SHOPIFY_SHOP: "shop.example.myshopify.com",
    SHOPIFY_ACCESS_TOKEN: "test-token",
    SUPABASE_URL,
    SUPABASE_ANON_KEY: "anon-key",
    ...overrides,
  };
}

function staffRequest(token, init = {}) {
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (!headers.has("Origin")) headers.set("Origin", "https://core.sollentunadansochscenskola.se");
  return new Request("https://shopify-cache.test/", { method: init.method || "GET", headers });
}

const previousPayload = {
  updatedAt: "2026-12-01T00:00:00.000Z",
  orders: [
    {
      id: 1,
      created_at: "2026-12-01T10:00:00Z",
      total_price: "100.00",
      financial_status: "paid",
      line_items: [{ product_id: 9, title: "Kaffe", quantity: 1, price: "100.00" }],
    },
  ],
  products: [{ id: 9, title: "Kaffe", variants: [{ price: "100.00" }] }],
};

const rawOrder = {
  id: 42,
  created_at: "2026-12-31T12:00:00Z",
  total_price: "80.00",
  financial_status: "paid",
  token: "secret-order-token",
  cart_token: "secret-cart",
  checkout_token: "secret-checkout",
  email: "kund@example.com",
  phone: "0700000000",
  contact_email: "kund@example.com",
  browser_ip: "1.2.3.4",
  customer: { id: 7, email: "kund@example.com" },
  billing_address: { address1: "Gatan 1" },
  shipping_address: { address1: "Gatan 1" },
  note: "hemlig anteckning",
  line_items: [
    {
      product_id: 9,
      title: "Kaffe",
      quantity: 2,
      price: "40.00",
      sku: "KAFFE",
      vendor: "SDS",
    },
  ],
};

const rawProduct = {
  id: 9,
  title: "Kaffe",
  body_html: "<p>hemligt</p>",
  variants: [{ id: 1, price: "40.00", sku: "KAFFE", inventory_quantity: 3 }],
  image: { src: "https://cdn.example/kaffe.jpg", alt: "Kaffe" },
};

function mockNetwork({ role = "admin", shopify = "ok", orders, products } = {}) {
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/auth/v1/.well-known/jwks.json")) {
      return Response.json({ keys: [publicJwk] });
    }
    if (url.pathname.includes("/rest/v1/user_profiles")) {
      return Response.json(role ? [{ role }] : []);
    }
    if (url.hostname === "shop.example.myshopify.com") {
      if (shopify === "fail") return new Response("nope", { status: 503 });
      if (shopify === "partial" && url.pathname.endsWith("/products.json")) {
        return new Response("nope", { status: 500 });
      }
      if (url.pathname.endsWith("/orders.json")) {
        return Response.json({ orders: orders ?? [rawOrder] });
      }
      if (url.pathname.endsWith("/products.json")) {
        return Response.json({ products: products ?? [rawProduct] });
      }
    }
    throw new Error("unexpected fetch " + url.href);
  };
}

beforeEach(async () => {
  resetJwksCache();
  keyPair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  publicJwk = await webcrypto.subtle.exportKey("jwk", keyPair.publicKey);
  publicJwk.kid = KID;
  publicJwk.alg = "ES256";
  publicJwk.use = "sig";
  mockNetwork();
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("whitelist keeps only Shop/iOS fields and drops tokens and PII", () => {
  const order = sanitizeOrder(rawOrder);
  assert.deepEqual(Object.keys(order).sort(), ["created_at", "financial_status", "id", "line_items", "total_price"]);
  assert.deepEqual(Object.keys(order.line_items[0]).sort(), ["price", "product_id", "quantity", "title"]);
  const product = sanitizeProduct(rawProduct);
  assert.deepEqual(Object.keys(product).sort(), ["id", "image", "title", "variants"]);
  assert.deepEqual(Object.keys(product.variants[0]), ["price"]);
  assert.deepEqual(Object.keys(product.image), ["src"]);
  const payload = buildCachePayload([rawOrder], [rawProduct], "2027-01-01T00:00:00.000Z");
  assert.equal(payloadContainsForbiddenFields(payload), false);
  const text = JSON.stringify(payload);
  assert.doesNotMatch(text, /secret-order-token|kund@example.com|0700000000|1\.2\.3\.4|hemlig/);
});

test("GET without Authorization returns 401", async () => {
  const env = makeEnv({ SHOPIFY_CACHE: makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) }) });
  const res = await worker.fetch(staffRequest(null), env);
  assert.equal(res.status, 401);
});

test("GET with invalid JWT returns 401", async () => {
  const env = makeEnv({ SHOPIFY_CACHE: makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) }) });
  const res = await worker.fetch(staffRequest("not-a-jwt"), env);
  assert.equal(res.status, 401);
});

test("GET with valid JWT but non-staff role returns 403", async () => {
  mockNetwork({ role: "parent" });
  const token = await signJwt({ sub: USER_ID, exp: Math.floor(Date.now() / 1000) + 3600 });
  const env = makeEnv({ SHOPIFY_CACHE: makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) }) });
  const res = await worker.fetch(staffRequest(token), env);
  assert.equal(res.status, 403);
});

for (const role of ["admin", "teacher", "receptionist"]) {
  test(`GET allows staff role ${role}`, async () => {
    mockNetwork({ role });
    const token = await signJwt({ sub: USER_ID, exp: Math.floor(Date.now() / 1000) + 3600 });
    const env = makeEnv({ SHOPIFY_CACHE: makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) }) });
    const res = await worker.fetch(staffRequest(token), env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.orders[0].id, 1);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://core.sollentunadansochscenskola.se");
  });
}

test("OPTIONS returns CORS headers for Core origins", async () => {
  const req = new Request("https://shopify-cache.test/", {
    method: "OPTIONS",
    headers: { Origin: "https://sds-core.pages.dev" },
  });
  const res = await worker.fetch(req, makeEnv());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://sds-core.pages.dev");
  assert.match(res.headers.get("Access-Control-Allow-Headers") || "", /Authorization/);
});

test("preview pages.dev origins are allowed", () => {
  assert.equal(isAllowedOrigin("https://abc123.sds-core.pages.dev"), true);
  assert.equal(isAllowedOrigin("https://evil.example"), false);
  const headers = corsHeadersFor(new Request("https://x", { headers: { Origin: "https://evil.example" } }));
  assert.equal(headers["Access-Control-Allow-Origin"], undefined);
});

test("refresh writes whitelisted payload on success", async () => {
  const env = makeEnv();
  const result = await refreshShopifyCache(env);
  assert.equal(result.wrote, true);
  const stored = JSON.parse(env.SHOPIFY_CACHE.store.get("shopify:data:v1"));
  assert.equal(stored.orders[0].id, 42);
  assert.equal(stored.orders[0].token, undefined);
  assert.equal(stored.orders[0].email, undefined);
  assert.equal(stored.products[0].image.src, "https://cdn.example/kaffe.jpg");
});

test("failed Shopify fetch keeps previous KV data", async () => {
  mockNetwork({ shopify: "fail" });
  const kv = makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) });
  const env = makeEnv({ SHOPIFY_CACHE: kv });
  const result = await refreshShopifyCache(env);
  assert.equal(result.wrote, false);
  assert.equal(kv.store.get("shopify:data:v1"), JSON.stringify(previousPayload));
});

test("partial Shopify fetch keeps previous KV data", async () => {
  mockNetwork({ shopify: "partial" });
  const kv = makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) });
  const env = makeEnv({ SHOPIFY_CACHE: kv });
  const result = await refreshShopifyCache(env);
  assert.equal(result.wrote, false);
  assert.equal(kv.store.get("shopify:data:v1"), JSON.stringify(previousPayload));
});

test("cron without Shopify secrets keeps KV empty", async () => {
  const kv = makeKv();
  const env = makeEnv({
    SHOPIFY_CACHE: kv,
    SHOPIFY_ACCESS_TOKEN: "",
    SHOPIFY_CLIENT_ID: "",
    SHOPIFY_SECRET: "",
  });
  const result = await refreshShopifyCache(env);
  assert.equal(result.wrote, false);
  assert.equal(kv.store.has("shopify:data:v1"), false);
});

test("GET returns 503 when KV is empty", async () => {
  const token = await signJwt({ sub: USER_ID, exp: Math.floor(Date.now() / 1000) + 3600 });
  const res = await worker.fetch(staffRequest(token), makeEnv());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "cache_empty" });
});

test("empty Shopify payload does not overwrite previous KV data", async () => {
  mockNetwork({ orders: [], products: [] });
  const kv = makeKv({ "shopify:data:v1": JSON.stringify(previousPayload) });
  const env = makeEnv({ SHOPIFY_CACHE: kv });
  const result = await refreshShopifyCache(env);
  assert.equal(result.wrote, false);
  assert.equal(JSON.parse(kv.store.get("shopify:data:v1")).orders[0].id, 1);
});
