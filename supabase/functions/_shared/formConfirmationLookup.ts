export const RECENT_SUBMISSION_WINDOW_MS = 30 * 60 * 1000

export interface ConfirmationSubmissionRow {
  id: string
  form_id: string
  respondent_name: string | null
  respondent_email: string | null
  selected_option_keys: string[] | null
  submitted_at: string
  confirmation_email_sent_at: string | null
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function recentSubmissionSince(now = Date.now()): string {
  return new Date(now - RECENT_SUBMISSION_WINDOW_MS).toISOString()
}

export function emailsMatch(left: string | null | undefined, right: string): boolean {
  return Boolean(left && left.trim().toLowerCase() === right.trim().toLowerCase())
}

export function isRecentSubmission(submittedAt: string, sinceIso: string): boolean {
  return submittedAt >= sinceIso
}

export function submissionMatchesRequest(
  submission: ConfirmationSubmissionRow,
  request: { formId: string; email: string; sinceIso: string },
): boolean {
  return (
    submission.form_id === request.formId &&
    emailsMatch(submission.respondent_email, request.email) &&
    isRecentSubmission(submission.submitted_at, request.sinceIso)
  )
}

export function pickOldestUnclaimedSubmission(
  rows: ConfirmationSubmissionRow[],
): ConfirmationSubmissionRow | null {
  const unclaimed = rows
    .filter((row) => !row.confirmation_email_sent_at)
    .sort((left, right) => left.submitted_at.localeCompare(right.submitted_at) || left.id.localeCompare(right.id))

  return unclaimed[0] ?? null
}
