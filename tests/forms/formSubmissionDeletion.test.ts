import { describe, expect, it } from 'vitest'
import {
  chunk,
  deleteConfirmationTitle,
  incompleteDeletionMessage,
  removeSubmissions,
} from '../../src/utils/formSubmissionDeletion'

const anna = { id: 'a', respondent_name: 'Anna Test', respondent_email: 'anna@example.com' }
const noName = { id: 'b', respondent_name: ' ', respondent_email: 'b@example.com' }
const anonymous = { id: 'c', respondent_name: null, respondent_email: null }

describe('radera formulärsvar', () => {
  it('namnger anmälan i bekräftelsen', () => {
    expect(deleteConfirmationTitle([anna])).toBe('Är du säker på att du vill radera anmälan för Anna Test?')
    expect(deleteConfirmationTitle([noName])).toContain('b@example.com')
    expect(deleteConfirmationTitle([anonymous])).toContain('okänd person')
    expect(deleteConfirmationTitle([anna, noName])).toContain('2 anmälningar')
  })

  it('tar bara bort de raderade raderna ur listan', () => {
    expect(removeSubmissions([anna, noName, anonymous], ['a', 'c'])).toEqual([noName])
    expect(removeSubmissions(undefined, ['a'])).toBeUndefined()
  })

  it('rapporterar när databasen raderade färre rader än begärt', () => {
    expect(incompleteDeletionMessage(2, 2)).toBeNull()
    expect(incompleteDeletionMessage(1, 0)).toContain('Inget raderades')
    expect(incompleteDeletionMessage(3, 2)).toContain('2 av 3')
  })

  it('delar upp stora raderingar', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})
