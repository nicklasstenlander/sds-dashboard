import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  buildFormConfirmationEmail,
  defaultFromEmail,
  defaultReplyToEmail,
  isValidEmail,
  type ConfirmationCourse,
} from '../_shared/formConfirmationEmail.ts'
import {
  isUuid,
  recentSubmissionSince,
  submissionMatchesRequest,
  type ConfirmationSubmissionRow,
} from '../_shared/formConfirmationLookup.ts'
import {
  selectCourseChoiceCourses,
  type ConfirmationFormField,
  type ConfirmationFormOption,
} from '../_shared/formConfirmationCourses.ts'

interface ConfirmationRequest {
  formId?: unknown
  email?: unknown
  submissionId?: unknown
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  let supabase: ReturnType<typeof createClient> | null = null
  let claimedSubmissionId: string | null = null
  let emailSent = false

  try {
    const payload = (await req.json()) as ConfirmationRequest
    const formId = typeof payload.formId === 'string' ? payload.formId.trim() : ''
    const email = typeof payload.email === 'string' ? payload.email.trim() : ''
    const submissionId = typeof payload.submissionId === 'string' ? payload.submissionId.trim() : ''

    if (!isUuid(formId) || !isValidEmail(email) || (submissionId && !isUuid(submissionId))) {
      return json({ sent: false, reason: 'invalid_request' }, 400)
    }

    supabase = createServiceClient()
    const { data: form, error: formError } = await supabase
      .from('forms')
      .select('id, title, status, send_confirmation_email')
      .eq('id', formId)
      .maybeSingle()

    if (formError) throw formError
    if (!form || form.status !== 'published' || form.send_confirmation_email !== true) {
      return json({ sent: false, reason: 'disabled' })
    }

    const since = recentSubmissionSince()
    const submission = submissionId
      ? await loadSubmissionById(supabase, { submissionId, formId, email, sinceIso: since })
      : await loadOldestUnclaimedSubmission(supabase, { formId, email, sinceIso: since })

    if (!submission?.respondent_email || !isValidEmail(submission.respondent_email)) {
      if (!submissionId && await hasRecentSubmission(supabase, { formId, email, sinceIso: since })) {
        return json({ sent: false, reason: 'already_sent' })
      }
      return json({ sent: false, reason: 'no_submission' })
    }
    if (submission.confirmation_email_sent_at) {
      return json({ sent: false, reason: 'already_sent' })
    }

    const claimed = await claimSubmission(supabase, submission.id)
    if (!claimed) {
      if (submissionId) {
        return json({ sent: false, reason: 'already_sent' })
      }

      const retry = await claimOldestUnclaimedSubmission(supabase, { formId, email, sinceIso: since })
      if (!retry) {
        return json({ sent: false, reason: 'already_sent' })
      }
      claimedSubmissionId = retry.id
      return await sendClaimedConfirmation(supabase, form.title, retry, () => {
        emailSent = true
      })
    }

    claimedSubmissionId = submission.id
    return await sendClaimedConfirmation(supabase, form.title, submission, () => {
      emailSent = true
    })
  } catch (error) {
    console.error('send-form-confirmation failed', error)
    if (supabase && claimedSubmissionId && !emailSent) {
      await releaseConfirmationClaim(supabase, claimedSubmissionId)
    }
    return json({ sent: false, reason: 'error' })
  }
})

async function sendClaimedConfirmation(
  supabase: ReturnType<typeof createClient>,
  formTitle: string,
  submission: ConfirmationSubmissionRow,
  markSent: () => void,
): Promise<Response> {
  const courses = await loadSelectedCourses(supabase, submission.form_id, submission.selected_option_keys ?? [])
  const emailContent = buildFormConfirmationEmail({
    formTitle,
    participantName: submission.respondent_name,
    courses,
  })

  const sent = await sendResendEmail({
    to: submission.respondent_email as string,
    subject: emailContent.subject,
    html: emailContent.html,
    text: emailContent.text,
    idempotencyKey: `form-confirmation/${submission.id}`,
  })

  if (!sent) {
    await releaseConfirmationClaim(supabase, submission.id)
    return json({ sent: false, reason: 'send_failed' })
  }

  markSent()
  return json({ sent: true })
}

async function loadSubmissionById(
  supabase: ReturnType<typeof createClient>,
  request: { submissionId: string; formId: string; email: string; sinceIso: string },
): Promise<ConfirmationSubmissionRow | null> {
  const { data, error } = await supabase
    .from('form_submissions')
    .select('id, form_id, respondent_name, respondent_email, selected_option_keys, submitted_at, confirmation_email_sent_at')
    .eq('id', request.submissionId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null

  const submission = data as ConfirmationSubmissionRow
  return submissionMatchesRequest(submission, request) ? submission : null
}

async function hasRecentSubmission(
  supabase: ReturnType<typeof createClient>,
  request: { formId: string; email: string; sinceIso: string },
): Promise<boolean> {
  const { data, error } = await supabase
    .from('form_submissions')
    .select('id')
    .eq('form_id', request.formId)
    .eq('respondent_email', request.email)
    .gte('submitted_at', request.sinceIso)
    .limit(1)
    .maybeSingle()

  if (error) throw error
  return Boolean(data)
}

async function loadOldestUnclaimedSubmission(
  supabase: ReturnType<typeof createClient>,
  request: { formId: string; email: string; sinceIso: string },
): Promise<ConfirmationSubmissionRow | null> {
  const { data, error } = await supabase
    .from('form_submissions')
    .select('id, form_id, respondent_name, respondent_email, selected_option_keys, submitted_at, confirmation_email_sent_at')
    .eq('form_id', request.formId)
    .eq('respondent_email', request.email)
    .gte('submitted_at', request.sinceIso)
    .is('confirmation_email_sent_at', null)
    .order('submitted_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  return (data as ConfirmationSubmissionRow | null) ?? null
}

async function claimOldestUnclaimedSubmission(
  supabase: ReturnType<typeof createClient>,
  request: { formId: string; email: string; sinceIso: string },
): Promise<ConfirmationSubmissionRow | null> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = await loadOldestUnclaimedSubmission(supabase, request)
    if (!candidate) return null
    const claimed = await claimSubmission(supabase, candidate.id)
    if (claimed) return candidate
  }
  return null
}

async function claimSubmission(
  supabase: ReturnType<typeof createClient>,
  submissionId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('form_submissions')
    .update({ confirmation_email_sent_at: new Date().toISOString() })
    .eq('id', submissionId)
    .is('confirmation_email_sent_at', null)
    .select('id')
    .maybeSingle()

  if (error) throw error
  return Boolean(data)
}

async function releaseConfirmationClaim(
  supabase: ReturnType<typeof createClient>,
  submissionId: string,
): Promise<void> {
  const { error } = await supabase
    .from('form_submissions')
    .update({ confirmation_email_sent_at: null })
    .eq('id', submissionId)

  if (error) {
    console.error('Kunde inte återställa bekräftelsemejl-claim', error)
  }
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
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

  const { data: fields, error: fieldsError } = await supabase
    .from('form_fields')
    .select('id, type')
    .eq('form_id', formId)
    .eq('type', 'course_choice')

  if (fieldsError) throw fieldsError

  const courseFields = (fields ?? []) as ConfirmationFormField[]
  const fieldIds = courseFields.map((field) => field.id)
  if (fieldIds.length === 0) return []

  const { data, error } = await supabase
    .from('form_options')
    .select('key, label, day_time, location, level, sort_order, field_id')
    .eq('form_id', formId)
    .in('key', selectedKeys)
    .in('field_id', fieldIds)
    .order('sort_order')

  if (error) throw error

  return selectCourseChoiceCourses(
    selectedKeys,
    (data ?? []) as ConfirmationFormOption[],
    courseFields,
  )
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
