export const SUBMIT_TIMEOUT_MS = 20_000

export type FormSubmissionFailure = 'timeout' | 'network' | 'rejected'

/**
 * Innehåller medvetet varken databasens meddelande eller detaljer. De kan citera
 * värden ur raden och får inte följa med till Sentry.
 */
export class FormSubmissionError extends Error {
  readonly reason: FormSubmissionFailure
  readonly code: string | undefined
  readonly status: number | undefined

  constructor(reason: FormSubmissionFailure, { code, status }: { code?: string; status?: number } = {}) {
    super(`Formulärsvar kunde inte skickas (${[reason, status, code].filter(Boolean).join(', ')})`)
    this.name = 'FormSubmissionError'
    this.reason = reason
    this.code = code || undefined
    this.status = status || undefined
  }
}

/**
 * Avbryter anropet efter timeoutMs. Kapplöpningen behövs utöver signalen, eftersom
 * supabase-js kan vänta på sessionen innan själva nätverksanropet startar.
 */
export async function withTimeout<T>(timeoutMs: number, run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new FormSubmissionError('timeout'))
      controller.abort()
    }, timeoutMs)
  })
  try {
    return await Promise.race([run(controller.signal), timeout])
  } finally {
    clearTimeout(timer)
  }
}

export interface SubmissionAttempt {
  id: string
  content: string
}

/**
 * Samma svar behåller sitt id vid nytt försök. Ändrade svar får ett nytt id: annars
 * skulle rättelsen tyst försvinna om det första försöket trots allt sparades.
 */
export function nextAttempt(
  previous: SubmissionAttempt | null,
  formId: string,
  answers: Record<string, unknown>,
): SubmissionAttempt {
  const content = JSON.stringify([formId, Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1))])
  return previous?.content === content ? previous : { id: createSubmissionId(), content }
}

export function createSubmissionId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Äldre Safari saknar randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}
