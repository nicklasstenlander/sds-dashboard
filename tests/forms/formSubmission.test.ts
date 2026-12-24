import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSubmissionId, nextAttempt } from '../../src/utils/formSubmission'
import type { FormField } from '../../src/services/formsService'

// Riktig supabase-js mot en lokal server som svarar som PostgREST.
type Mode = 'ok' | 'hang' | 'save-then-drop' | 'reject'

const FORM_ID = '11111111-1111-4111-8111-111111111111'
const fields = [{ key: 'epost', label: 'E-post', type: 'email' }] as FormField[]
const answers = { epost: 'elev@example.com' }

let server: Server
let submitForm: typeof import('../../src/services/formsService').submitForm
let mode: Mode = 'ok'
const rows = new Map<string, unknown>()
const confirmations: string[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (part) => { raw += part })
    req.on('end', () => {
      const body = JSON.parse(raw)
      const reply = (status: number, value?: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(value ? JSON.stringify(value) : undefined)
      }
      if (req.url?.includes('/functions/')) {
        confirmations.push(body.submissionId)
        return reply(200, { sent: true })
      }
      if (mode === 'hang') return
      if (mode === 'reject') {
        return reply(400, { code: '23514', message: 'fel för elev@example.com', details: 'Failing row contains (elev@example.com)', hint: null })
      }
      if (rows.has(body.id)) {
        return reply(409, { code: '23505', message: 'duplicate key value violates unique constraint "form_submissions_pkey"', details: null, hint: null })
      }
      rows.set(body.id, body)
      if (mode === 'save-then-drop') return void req.socket.destroy()
      reply(201)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  vi.stubEnv('VITE_SUPABASE_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test')
  ;({ submitForm } = await import('../../src/services/formsService'))
})

afterAll(() => {
  vi.unstubAllEnvs()
  server.closeAllConnections()
  server.close()
})

beforeEach(() => {
  mode = 'ok'
  rows.clear()
  confirmations.length = 0
})

describe('submitForm', () => {
  it('sparar en gång när svaret försvinner efter att raden sparats', async () => {
    const id = createSubmissionId()
    mode = 'save-then-drop'
    await expect(submitForm(FORM_ID, answers, fields, id)).rejects.toMatchObject({ reason: 'network' })
    expect(rows.size).toBe(1)
    expect(confirmations).toEqual([])

    mode = 'ok'
    await submitForm(FORM_ID, answers, fields, id)
    expect(rows.size).toBe(1)
    await vi.waitFor(() => expect(confirmations).toEqual([id]))
  })

  it('avbryter ett anrop som aldrig får svar', async () => {
    mode = 'hang'
    const failure = submitForm(FORM_ID, answers, fields, createSubmissionId(), 50)
    await expect(failure).rejects.toMatchObject({ reason: 'timeout' })
  })

  it('kastar ett riktigt Error utan formulärinnehåll', async () => {
    mode = 'reject'
    const error = await submitForm(FORM_ID, answers, fields, createSubmissionId()).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(error).toMatchObject({ reason: 'rejected', code: '23514', status: 400 })
    const all = Object.getOwnPropertyNames(error).map((key) => String((error as Record<string, unknown>)[key])).join()
    expect(all).not.toContain('elev@example.com')
  })
})

describe('nextAttempt', () => {
  it('återanvänder id för samma svar men inte för ändrade', () => {
    const first = nextAttempt(null, FORM_ID, { a: '1', b: '2' })
    expect(nextAttempt(first, FORM_ID, { b: '2', a: '1' }).id).toBe(first.id)
    expect(nextAttempt(first, FORM_ID, { a: '1', b: '3' }).id).not.toBe(first.id)
  })

  it('skapar giltigt uuid utan randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
    expect(createSubmissionId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    vi.unstubAllGlobals()
  })
})
