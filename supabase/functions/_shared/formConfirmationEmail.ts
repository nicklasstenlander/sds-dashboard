export interface ConfirmationCourse {
  label: string
  dayTime?: string | null
  location?: string | null
  level?: string | null
}

export interface FormConfirmationEmailInput {
  formTitle: string
  participantName?: string | null
  courses: ConfirmationCourse[]
}

export interface FormConfirmationEmail {
  subject: string
  text: string
  html: string
}

const DEFAULT_FROM_EMAIL = 'Sollentuna Dans & Scenskola <info@sollentunadansochscenskola.se>'
const DEFAULT_REPLY_TO_EMAIL = 'info@sollentunadansochscenskola.se'

export function defaultFromEmail(): string {
  return DEFAULT_FROM_EMAIL
}

export function defaultReplyToEmail(): string {
  return DEFAULT_REPLY_TO_EMAIL
}

export function formatCourseLine(course: ConfirmationCourse): string {
  return [course.label, course.dayTime, course.location, course.level]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(', ')
}

export function buildFormConfirmationEmail(input: FormConfirmationEmailInput): FormConfirmationEmail {
  const formTitle = input.formTitle.trim() || 'formuläret'
  const participantName = input.participantName?.trim() || ''
  const courseLines = input.courses.map(formatCourseLine).filter(Boolean)

  const subject = `Din anmälan till ${formTitle}`

  const textParts = [
    'Hej,',
    '',
    `Du har skickat in din anmälan till ${formTitle}.`,
  ]

  if (participantName) {
    textParts.push('', `Du har anmält ${participantName}.`)
  }

  if (courseLines.length > 0) {
    textParts.push('', 'Du har valt följande kurser och tider:')
    courseLines.forEach((line) => {
      textParts.push(`• ${line}`)
    })
  }

  textParts.push(
    '',
    'Du får den här bekräftelsen så att du har din anmälan sparad.',
    '',
    'Du kan svara på det här mejlet om du har frågor.',
    '',
    'Vänliga hälsningar',
    'Sollentuna Dans & Scenskola',
  )

  const htmlCourses = courseLines.length > 0
    ? `<p>Du har valt följande kurser och tider:</p><ul>${courseLines
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join('')}</ul>`
    : ''

  const html = `<!DOCTYPE html>
<html lang="sv" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body>
    <div lang="sv" dir="ltr">
      <h1>Din anmälan till ${escapeHtml(formTitle)}</h1>
      <p>Hej,</p>
      <p>Du har skickat in din anmälan till ${escapeHtml(formTitle)}.</p>
      ${participantName ? `<p>Du har anmält ${escapeHtml(participantName)}.</p>` : ''}
      ${htmlCourses}
      <p>Du får den här bekräftelsen så att du har din anmälan sparad.</p>
      <p>Du kan svara på det här mejlet om du har frågor.</p>
      <p>Vänliga hälsningar<br />Sollentuna Dans &amp; Scenskola</p>
    </div>
  </body>
</html>`

  return {
    subject,
    text: textParts.join('\n'),
    html,
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}
