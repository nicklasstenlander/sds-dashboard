import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  buildFormConfirmationEmail,
  defaultFromEmail,
  defaultReplyToEmail,
  isValidEmail,
  type ConfirmationCourse,
} from '../_shared/formConfirmationEmail.ts'

const RECENT_SUBMISSION_WINDOW_MS = 30 * 60 * 1000

interface ConfirmationRequest {
  formId?: unknown
  email?: unknown
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const payload = (await req.json()) as ConfirmationRequest
    const formId = typeof payload.formId === 'string' ? payload.formId.trim() : ''
    const email = typeof payload.email === 'string' ? payload.email.trim() : ''

    if (!isUuid(formId) || !isValidEmail(email)) {
      return json({ sent: false, reason: 'invalid_request' }, 400)
    }

    const supabase = createServiceClient()
    const { data: form, error: formError } = await supabase
      .from('forms')
      .select('id, title, status, send_confirmation_email')
      .eq('id', formId)
      .maybeSingle()

    if (formError) throw formError
    if (!form || form.status !== 'published' || form.send_confirmation_email !== true) {
      return json({ sent: false, reason: 'disabled' })
    }

    const since = new Date(Date.now() - RECENT_SUBMISSION_WINDOW_MS).toISOString()
    const { data: submission, error: submissionError } = await supabase
      .from('form_submissions')
      .select('id, respondent_name, respondent_email, selected_option_keys, submitted_at, confirmation_email_sent_at')
      .eq('form_id', formId)
      .eq('respondent_email', email)
      .gte('submitted_at', since)
      .order('submitted_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (submissionError) throw submissionError
    if (!submission?.respondent_email || !isValidEmail(submission.respondent_email)) {
      return json({ sent: false, reason: 'no_submission' })
    }
    if (submission.confirmation_email_sent_at) {
      return json({ sent: false, reason: 'already_sent' })
    }

    const { data: claimed, error: claimError } = await supabase
      .from('form_submissions')
      .update({ confirmation_email_sent_at: new Date().toISOString() })
      .eq('id', submission.id)
      .is('confirmation_email_sent_at', null)
      .select('id')
      .maybeSingle()

    if (claimError) throw claimError
    if (!claimed) {
      return json({ sent: false, reason: 'already_sent' })
    }

    const courses = await loadSelectedCourses(supabase, formId, submission.selected_option_keys ?? [])
    const emailContent = buildFormConfirmationEmail({
      formTitle: form.title,
      participantName: submission.respondent_name,
      courses,
    })

    const sent = await sendResendEmail({
      to: submission.respondent_email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
      idempotencyKey: `form-confirmation/${submission.id}`,
    })

    if (!sent) {
      await supabase
        .from('form_submissions')
        .update({ confirmation_email_sent_at: null })
        .eq('id', submission.id)
      return json({ sent: false, reason: 'send_failed' })
    }

    return json({ sent: true })
  } catch (error) {
    console.error('send-form-confirmation failed', error)
    return json({ sent: false, reason: 'error' })
  }
})

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function createServiceClient() {
  const url = Deno.env.get('SUPABASE_URL')
  const secretKeys = parseNamedKeys(Deno.env.get('SUPABASE_SECRET_KEYS'))
  const key =
    secretKeys.default ||
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
    Deno.env.get('SUPABASE_SECRET_KEY')

  if (!url || !key) {
    throw new Error('Supabase service credentials saknas')
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

function parseNamedKeys(raw: string | undefined): Record<string, string> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    )
  } catch {
    return {}
  }
}

async function loadSelectedCourses(
  supabase: ReturnType<typeof createClient>,
  formId: string,
  selectedKeys: string[],
): Promise<ConfirmationCourse[]> {
  if (selectedKeys.length === 0) return []

  const { data, error } = await supabase
    .from('form_options')
    .select('key, label, day_time, location, level, sort_order')
    .eq('form_id', formId)
    .in('key', selectedKeys)
    .order('sort_order')

  if (error) throw error

  const byKey = new Map((data ?? []).map((option) => [option.key as string, option]))
  return selectedKeys.flatMap((key) => {
    const option = byKey.get(key)
    if (!option) return []
    return [{
      label: String(option.label ?? key),
      dayTime: option.day_time as string | null,
      location: option.location as string | null,
      level: option.level as string | null,
    }]
  })
}

async function sendResendEmail(input: {
  to: string
  subject: string
  html: string
  text: string
  idempotencyKey: string
}): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY')
  if (!apiKey) {
    console.error('RESEND_API_KEY saknas')
    return false
  }

  const from = Deno.env.get('FROM_EMAIL')?.trim() || defaultFromEmail()
  const replyTo = Deno.env.get('REPLY_TO_EMAIL')?.trim() || defaultReplyToEmail()

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      reply_to: replyTo,
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
  })

  if (!response.ok) {
    const detail = await response.text()
    console.error('Resend error', response.status, detail)
    return false
  }

  return true
}
