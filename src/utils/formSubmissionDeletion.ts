import type { FormSubmission } from '../services/formsService'

type SubmissionIdentity = Pick<FormSubmission, 'respondent_name' | 'respondent_email'>

export function submissionLabel(submission: SubmissionIdentity): string {
  return submission.respondent_name?.trim() || submission.respondent_email?.trim() || 'okänd person'
}

export function deleteConfirmationTitle(submissions: SubmissionIdentity[]): string {
  return submissions.length === 1
    ? `Är du säker på att du vill radera anmälan för ${submissionLabel(submissions[0])}?`
    : `Är du säker på att du vill radera ${submissions.length} anmälningar?`
}

export function removeSubmissions<T extends { id: string }>(submissions: T[] | undefined, deletedIds: string[]): T[] | undefined {
  if (!submissions) return submissions
  const deleted = new Set(deletedIds)
  return submissions.filter((submission) => !deleted.has(submission.id))
}

/** RLS ger inget fel när en rad inte får raderas, bara färre raderade rader. */
export function incompleteDeletionMessage(requested: number, deleted: number): string | null {
  if (deleted >= requested) return null
  if (deleted === 0) return 'Inget raderades. Du saknar behörighet, eller så är anmälan redan borttagen.'
  return `${deleted} av ${requested} anmälningar raderades. Resten kunde inte raderas eller var redan borttagna.`
}

export function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}
