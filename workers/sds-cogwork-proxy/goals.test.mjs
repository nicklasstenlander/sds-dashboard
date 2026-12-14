// node --test workers/sds-cogwork-proxy/goals.test.mjs
// PUT /goals/:id mot en riktig SQLite-databas (node:sqlite) bakom ett D1-likt
// gränssnitt, med en äkta ES256-signerad personal-JWT.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { loadWorker, makeCtx, makeEnv } from '../../scripts/public-catalog-contract.mjs'

const WORKER_PATH = resolve(dirname(fileURLToPath(import.meta.url)), 'worker.js')
const JWKS_URL = 'https://vuokkdtyhmhkvfizsnwm.supabase.co/auth/v1/.well-known/jwks.json'
const USER_ID = '11111111-2222-4333-8444-555555555555'
const realFetch = globalThis.fetch

/** Minimal D1-adapter: prepare(sql).bind(...).run() / first() / all(). */
function d1(db) {
  return {
    prepare(sql) {
      let params = []
      const stmt = {
        bind(...args) { params = args; return stmt },
        async run() {
          const r = db.prepare(sql).run(...params)
          return { meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } }
        },
        async first() { return db.prepare(sql).get(...params) ?? null },
        async all() { return { results: db.prepare(sql).all(...params) } },
      }
      return stmt
    },
  }
}

const b64url = (bytes) => Buffer.from(bytes).toString('base64url')

async function staffToken() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'test-kid', alg: 'ES256' }
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: 'test-kid', typ: 'JWT' }))
  const payload = b64url(JSON.stringify({ sub: USER_ID, exp: Math.floor(Date.now() / 1000) + 3600 }))
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(`${header}.${payload}`))
  return { token: `${header}.${payload}.${b64url(new Uint8Array(sig))}`, jwk }
}

let worker, env, db, auth

beforeEach(async () => {
  worker = await loadWorker(WORKER_PATH)
  const { token, jwk } = await staffToken()
  auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url === JWKS_URL) return Response.json({ keys: [jwk] })
    if (url.startsWith('https://supabase.invalid/rest/v1/user_profiles')) return Response.json([{ role: 'admin' }])
    throw new Error('oväntat nätverksanrop: ' + url)
  }
  db = new DatabaseSync(':memory:')
  db.exec(`CREATE TABLE goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT,
    metric TEXT NOT NULL, target REAL NOT NULL, event_block_id TEXT, event_key TEXT,
    deadline TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')))`)
  db.prepare(`INSERT INTO goals (title, description, metric, target, event_block_id, deadline)
    VALUES ('Fyll VT27', 'Gammal beskrivning', 'bookings_count', 300, '20430', '2027-01-31')`).run()
  env = { ...makeEnv({}), DB: d1(db) }
})
afterEach(() => { globalThis.fetch = realFetch })

const put = (body) => worker.fetch(
  new Request('https://w.test/goals/1', { method: 'PUT', headers: auth, body: JSON.stringify(body) }),
  env,
  makeCtx(),
)

test('event_block_id: null flyttar målet till "Hela skolan"', async () => {
  const res = await put({ title: 'Fyll VT27', event_block_id: null })
  assert.equal(res.status, 200)
  assert.equal((await res.json()).event_block_id, null)
})

test('tom sträng tömmer också termin och beskrivning', async () => {
  const goal = await (await put({ event_block_id: '', description: '' })).json()
  assert.equal(goal.event_block_id, null)
  assert.equal(goal.description, null)
})

test('fält som inte skickas behålls (t.ex. arkivering från andra klienter)', async () => {
  const goal = await (await put({ archived: 1 })).json()
  assert.equal(goal.archived, 1)
  assert.equal(goal.event_block_id, '20430')
  assert.equal(goal.description, 'Gammal beskrivning')
  assert.equal(goal.title, 'Fyll VT27')
})

test('byte till en annan termin sparas', async () => {
  const goal = await (await put({ event_block_id: '19459', description: 'Ny' })).json()
  assert.equal(goal.event_block_id, '19459')
  assert.equal(goal.description, 'Ny')
})

test('utan personal-token: 401 och ingen ändring', async () => {
  const res = await worker.fetch(
    new Request('https://w.test/goals/1', { method: 'PUT', body: JSON.stringify({ event_block_id: null }) }),
    env,
    makeCtx(),
  )
  assert.equal(res.status, 401)
  assert.equal(db.prepare('SELECT event_block_id FROM goals WHERE id = 1').get().event_block_id, '20430')
})
