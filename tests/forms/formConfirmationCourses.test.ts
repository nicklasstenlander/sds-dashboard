import { describe, expect, it } from 'vitest'
import { buildFormConfirmationEmail } from '../../supabase/functions/_shared/formConfirmationEmail'
import {
  courseChoiceFieldIds,
  selectCourseChoiceCourses,
  type ConfirmationFormField,
  type ConfirmationFormOption,
} from '../../supabase/functions/_shared/formConfirmationCourses'

const courseField: ConfirmationFormField = { id: 'field-courses', type: 'course_choice' }
const checkboxField: ConfirmationFormField = { id: 'field-existing', type: 'checkboxes' }

const showjazz: ConfirmationFormOption = {
  key: 'showjazz',
  label: 'Showjazz',
  field_id: courseField.id,
  day_time: 'Lördag 10:00-10:30',
  location: null,
  level: '7-9 år',
}

const barnbalett: ConfirmationFormOption = {
  key: 'barnbalett',
  label: 'Barnbalett',
  field_id: courseField.id,
  day_time: 'Lördag 10:30-11:00',
  location: 'Sal 1',
  level: '5-7 år',
}

const existingStudent: ConfirmationFormOption = {
  key: 'befintlig-elev',
  label: 'Ja, befintlig elev på Sollentuna Dans & Scenskola',
  field_id: checkboxField.id,
  day_time: null,
  location: null,
  level: null,
}

describe('form confirmation course selection', () => {
  it('keeps only options that belong to course_choice fields', () => {
    const courses = selectCourseChoiceCourses(
      ['befintlig-elev', 'showjazz', 'barnbalett'],
      [existingStudent, showjazz, barnbalett],
      [checkboxField, courseField],
    )

    expect(courses).toEqual([
      { label: 'Showjazz', dayTime: 'Lördag 10:00-10:30', location: null, level: '7-9 år' },
      { label: 'Barnbalett', dayTime: 'Lördag 10:30-11:00', location: 'Sal 1', level: '5-7 år' },
    ])
    expect(courses.map((course) => course.label)).not.toContain(
      'Ja, befintlig elev på Sollentuna Dans & Scenskola',
    )
  })

  it('returns no courses when the form has no course_choice fields', () => {
    expect(courseChoiceFieldIds([checkboxField]).size).toBe(0)
    expect(selectCourseChoiceCourses(
      ['befintlig-elev'],
      [existingStudent],
      [checkboxField],
    )).toEqual([])
  })

  it('returns no courses when none of the selected options are course choices', () => {
    expect(selectCourseChoiceCourses(
      ['befintlig-elev'],
      [existingStudent, showjazz],
      [checkboxField, courseField],
    )).toEqual([])
  })

  it('omits the courses section from the confirmation email when no course choices remain', () => {
    const courses = selectCourseChoiceCourses(
      ['befintlig-elev'],
      [existingStudent],
      [checkboxField, courseField],
    )
    const email = buildFormConfirmationEmail({
      formTitle: 'Öppet Hus VT27',
      participantName: 'Alex Andersson',
      courses,
    })

    expect(email.text).not.toContain('Du har valt följande kurser och tider:')
    expect(email.html).not.toContain('Valda kurser och tider')
    expect(email.text).not.toContain('Ja, befintlig elev på Sollentuna Dans & Scenskola')
    expect(email.html).not.toContain('Ja, befintlig elev på Sollentuna Dans &amp; Scenskola')
  })

  it('keeps selected course order and skips unknown keys', () => {
    expect(selectCourseChoiceCourses(
      ['barnbalett', 'missing', 'showjazz'],
      [showjazz, barnbalett],
      [courseField],
    ).map((course) => course.label)).toEqual(['Barnbalett', 'Showjazz'])
  })
})
