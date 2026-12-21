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
const SCHOOL_NAME = 'Sollentuna Dans & Scenskola'
const SCHOOL_EMAIL = 'info@sollentunadansochscenskola.se'
const SCHOOL_WEBSITE = 'https://www.sollentunadansochscenskola.se'
const LOGO_URL = 'https://core.sollentunadansochscenskola.se/logo.png'

const COLOR_CANVAS = '#CFDED2'
const COLOR_CARD = '#FFFFFF'
const COLOR_TEXT = '#1A2E2E'
const COLOR_TEXT_STRONG = '#0F0005'
const COLOR_MUTED = '#3D5252'
const COLOR_PINK_SOFT = '#F4D1CE'
const COLOR_PINK = '#DD5C86'
const COLOR_MINT = '#CFDED2'
const FONT_STACK = "Arial, Helvetica, sans-serif"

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
    SCHOOL_NAME,
    SCHOOL_EMAIL,
    SCHOOL_WEBSITE,
  )

  const html = buildHtmlEmail({
    subject,
    formTitle,
    participantName,
    courses: input.courses.filter((course) => formatCourseLine(course)),
  })

  return {
    subject,
    text: textParts.join('\n'),
    html,
  }
}

function buildHtmlEmail(input: {
  subject: string
  formTitle: string
  participantName: string
  courses: ConfirmationCourse[]
}): string {
  const preheader = `Du har skickat in din anmälan till ${input.formTitle}.`
  const summaryHtml = buildSummaryCard(input.participantName, input.courses)

  return `<!DOCTYPE html>
<html lang="sv" dir="ltr" xmlns="http://www.w3.org/1999/xhtml">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escapeHtml(input.subject)}</title>
    <!--[if mso]>
    <noscript>
      <xml>
        <o:OfficeDocumentSettings>
          <o:PixelsPerInch>96</o:PixelsPerInch>
        </o:OfficeDocumentSettings>
      </xml>
    </noscript>
    <![endif]-->
    <style type="text/css">
      :root { color-scheme: light; supported-color-schemes: light; }
      body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
      table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
      img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
      @media only screen and (max-width: 620px) {
        .sds-shell { width: 100% !important; }
        .sds-card { border-radius: 0 !important; }
        .sds-pad { padding-left: 20px !important; padding-right: 20px !important; }
      }
    </style>
  </head>
  <body style="margin:0; padding:0; background-color:${COLOR_CANVAS}; color:${COLOR_TEXT};">
    <div lang="sv" dir="ltr" style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent;">
      ${escapeHtml(preheader)}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR_CANVAS}" style="background-color:${COLOR_CANVAS}; margin:0; padding:0; width:100%;">
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table role="presentation" class="sds-shell" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px; max-width:600px;">
            <tr>
              <td class="sds-card" bgcolor="${COLOR_CARD}" style="background-color:${COLOR_CARD}; border-radius:20px; overflow:hidden; border:1px solid ${COLOR_PINK_SOFT};">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td bgcolor="${COLOR_PINK}" style="background-color:${COLOR_PINK}; height:6px; line-height:6px; font-size:0;">&nbsp;</td>
                  </tr>
                  <tr>
                    <td class="sds-pad" align="center" style="padding:28px 36px 8px 36px;">
                      <img src="${LOGO_URL}" alt="${escapeHtml(SCHOOL_NAME)}" width="88" height="88" style="display:block; width:88px; height:88px; margin:0 auto; border:0;" />
                      <p style="margin:14px 0 0 0; font-family:${FONT_STACK}; font-size:13px; letter-spacing:0.08em; text-transform:uppercase; color:${COLOR_MUTED};">
                        ${escapeHtml(SCHOOL_NAME)}
                      </p>
                    </td>
                  </tr>
                  <tr>
                    <td class="sds-pad" style="padding:18px 36px 8px 36px;">
                      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td bgcolor="${COLOR_MINT}" style="background-color:${COLOR_MINT}; border-radius:999px; padding:6px 12px; font-family:${FONT_STACK}; font-size:12px; font-weight:bold; color:${COLOR_TEXT};">
                            Bekräftelse
                          </td>
                        </tr>
                      </table>
                      <h1 style="margin:16px 0 0 0; font-family:${FONT_STACK}; font-size:26px; line-height:1.3; font-weight:bold; color:${COLOR_TEXT_STRONG};">
                        Din anmälan till ${escapeHtml(input.formTitle)}
                      </h1>
                    </td>
                  </tr>
                  <tr>
                    <td class="sds-pad" style="padding:12px 36px 8px 36px; font-family:${FONT_STACK}; font-size:16px; line-height:1.6; color:${COLOR_TEXT};">
                      <p style="margin:0 0 14px 0;">Hej,</p>
                      <p style="margin:0 0 14px 0;">Du har skickat in din anmälan till ${escapeHtml(input.formTitle)}.</p>
                      ${input.participantName ? `<p style="margin:0 0 14px 0;">Du har anmält ${escapeHtml(input.participantName)}.</p>` : ''}
                      ${input.courses.length > 0 ? `<p style="margin:0 0 8px 0;">Du har valt följande kurser och tider:</p>` : ''}
                    </td>
                  </tr>
                  ${summaryHtml}
                  <tr>
                    <td class="sds-pad" style="padding:8px 36px 28px 36px; font-family:${FONT_STACK}; font-size:16px; line-height:1.6; color:${COLOR_TEXT};">
                      <p style="margin:0 0 14px 0;">Du får den här bekräftelsen så att du har din anmälan sparad.</p>
                      <p style="margin:0;">Du kan svara på det här mejlet om du har frågor.</p>
                    </td>
                  </tr>
                  <tr>
                    <td bgcolor="${COLOR_PINK_SOFT}" style="background-color:${COLOR_PINK_SOFT}; padding:22px 36px; font-family:${FONT_STACK};">
                      <p style="margin:0 0 6px 0; font-size:14px; font-weight:bold; color:${COLOR_TEXT_STRONG};">${escapeHtml(SCHOOL_NAME)}</p>
                      <p style="margin:0 0 4px 0; font-size:14px; line-height:1.5;">
                        <a href="mailto:${SCHOOL_EMAIL}" style="color:${COLOR_TEXT}; text-decoration:underline;">${SCHOOL_EMAIL}</a>
                      </p>
                      <p style="margin:0; font-size:14px; line-height:1.5;">
                        <a href="${SCHOOL_WEBSITE}" style="color:${COLOR_PINK}; text-decoration:underline;">www.sollentunadansochscenskola.se</a>
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function buildSummaryCard(participantName: string, courses: ConfirmationCourse[]): string {
  if (!participantName && courses.length === 0) return ''

  const participantBlock = participantName
    ? `<p style="margin:0 0 4px 0; font-family:${FONT_STACK}; font-size:11px; letter-spacing:0.08em; text-transform:uppercase; color:${COLOR_MUTED};">Elev</p>
       <p style="margin:0 0 ${courses.length > 0 ? '18px' : '0'} 0; font-family:${FONT_STACK}; font-size:18px; font-weight:bold; color:${COLOR_TEXT_STRONG};">${escapeHtml(participantName)}</p>`
    : ''

  const coursesBlock = courses.length > 0
    ? `<p style="margin:0 0 10px 0; font-family:${FONT_STACK}; font-size:11px; letter-spacing:0.08em; text-transform:uppercase; color:${COLOR_MUTED};">Valda kurser och tider</p>
       ${courses.map((course, index) => buildCourseRow(course, index === courses.length - 1)).join('')}`
    : ''

  return `<tr>
    <td class="sds-pad" style="padding:8px 36px 16px 36px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR_MINT}" style="background-color:${COLOR_MINT}; border-radius:16px;">
        <tr>
          <td style="padding:20px 20px 18px 20px;">
            ${participantBlock}
            ${coursesBlock}
          </td>
        </tr>
      </table>
    </td>
  </tr>`
}

function buildCourseRow(course: ConfirmationCourse, isLast: boolean): string {
  const details = [course.dayTime, course.location, course.level]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(' · ')

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 ${isLast ? '0' : '10px'} 0;">
    <tr>
      <td bgcolor="${COLOR_CARD}" style="background-color:${COLOR_CARD}; border-radius:12px; padding:12px 14px; border-left:4px solid ${COLOR_PINK};">
        <p style="margin:0; font-family:${FONT_STACK}; font-size:15px; font-weight:bold; color:${COLOR_TEXT_STRONG};">${escapeHtml(course.label.trim())}</p>
        ${details ? `<p style="margin:4px 0 0 0; font-family:${FONT_STACK}; font-size:13px; line-height:1.45; color:${COLOR_TEXT};">${escapeHtml(details)}</p>` : ''}
      </td>
    </tr>
  </table>`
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
