import type { ConfirmationCourse } from './formConfirmationEmail.ts'

export interface ConfirmationFormField {
  id: string
  type: string
}

export interface ConfirmationFormOption {
  key: string
  label: string
  field_id: string
  day_time?: string | null
  location?: string | null
  level?: string | null
}

export function courseChoiceFieldIds(fields: ConfirmationFormField[]): Set<string> {
  return new Set(
    fields
      .filter((field) => field.type === 'course_choice')
      .map((field) => field.id),
  )
}

export function selectCourseChoiceCourses(
  selectedKeys: string[],
  options: ConfirmationFormOption[],
  fields: ConfirmationFormField[],
): ConfirmationCourse[] {
  if (selectedKeys.length === 0) return []

  const fieldIds = courseChoiceFieldIds(fields)
  if (fieldIds.size === 0) return []

  const byKey = new Map<string, ConfirmationFormOption>()
  for (const option of options) {
    if (!fieldIds.has(option.field_id)) continue
    if (!byKey.has(option.key)) byKey.set(option.key, option)
  }

  return selectedKeys.flatMap((key) => {
    const option = byKey.get(key)
    if (!option) return []
    return [{
      label: String(option.label ?? key),
      dayTime: option.day_time ?? null,
      location: option.location ?? null,
      level: option.level ?? null,
    }]
  })
}
