import { describe, expect, it } from 'vitest'
import {
  pickOldestUnclaimedSubmission,
  submissionMatchesRequest,
  type ConfirmationSubmissionRow,
} from '../../supabase/functions/_shared/formConfirmationLookup'

function row(overrides: Partial<ConfirmationSubmissionRow> & Pick<ConfirmationSubmissionRow, 'id' | 'submitted_at'>): ConfirmationSubmissionRow {
  return {
    form_id: 'form-1',
    respondent_name: 'Alex Andersson',
    respondent_email: 'parent@example.com',
    selected_option_keys: [],
    confirmation_email_sent_at: null,
    ...overrides,
  }
}

describe('form confirmation lookup', () => {
  it('picks the oldest unclaimed sibling submission for the same email', () => {
    const first = row({ id: 'a', submitted_at: '2026-12-21T10:00:00.000Z', respondent_name: 'Alex Andersson' })
    const second = row({ id: 'b', submitted_at: '2026-12-21T10:05:00.000Z', respondent_name: 'Sam Andersson' })

    expect(pickOldestUnclaimedSubmission([second, first])?.id).toBe('a')
    expect(pickOldestUnclaimedSubmission([
      { ...first, confirmation_email_sent_at: '2026-12-21T10:01:00.000Z' },
      second,
    ])?.id).toBe('b')
  })

  it('returns null when every recent submission is already claimed', () => {
    expect(pickOldestUnclaimedSubmission([
      row({ id: 'a', submitted_at: '2026-12-21T10:00:00.000Z', confirmation_email_sent_at: '2026-12-21T10:01:00.000Z' }),
    ])).toBeNull()
  })

  it('accepts a submission id only when form, email, and recency match', () => {
    const submission = row({ id: 'sub-1', submitted_at: '2026-12-21T10:00:00.000Z' })
    const request = {
      formId: 'form-1',
      email: 'Parent@example.com',
      sinceIso: '2026-12-21T09:30:00.000Z',
    }

    expect(submissionMatchesRequest(submission, request)).toBe(true)
    expect(submissionMatchesRequest(submission, { ...request, formId: 'other-form' })).toBe(false)
    expect(submissionMatchesRequest(submission, { ...request, email: 'other@example.com' })).toBe(false)
    expect(submissionMatchesRequest(submission, { ...request, sinceIso: '2026-12-21T10:30:00.000Z' })).toBe(false)
  })
})
