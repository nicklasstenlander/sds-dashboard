import { describe, expect, it } from 'vitest'
import {
  buildFormConfirmationEmail,
  defaultFromEmail,
  defaultReplyToEmail,
  formatCourseLine,
} from '../../supabase/functions/_shared/formConfirmationEmail'

describe('form confirmation email', () => {
  it('uses the school info address as the default sender', () => {
    expect(defaultFromEmail()).toBe('Sollentuna Dans & Scenskola <info@sollentunadansochscenskola.se>')
    expect(defaultReplyToEmail()).toBe('info@sollentunadansochscenskola.se')
  })

  it('includes the form title, participant name, and selected classes', () => {
    const email = buildFormConfirmationEmail({
      formTitle: 'Öppet Hus VT27',
      participantName: 'Alex Andersson',
      courses: [
        { label: 'Showjazz', dayTime: 'Lördag 10:00-10:30', level: '7-9 år' },
        { label: 'Barnbalett', dayTime: 'Lördag 10:30-11:00', location: 'Sal 1', level: '5-7 år' },
      ],
    })

    expect(email.subject).toBe('Din anmälan till Öppet Hus VT27')
    expect(email.text).toContain('Du har skickat in din anmälan till Öppet Hus VT27.')
    expect(email.text).toContain('Du har anmält Alex Andersson.')
    expect(email.text).toContain('Showjazz, Lördag 10:00-10:30, 7-9 år')
    expect(email.text).toContain('Barnbalett, Lördag 10:30-11:00, Sal 1, 5-7 år')
    expect(email.html).toContain('Alex Andersson')
    expect(email.html).toContain('lang="sv"')
  })

  it('renders a branded, email-client-safe HTML layout', () => {
    const email = buildFormConfirmationEmail({
      formTitle: 'Öppet Hus VT27',
      participantName: 'Alex Andersson',
      courses: [
        { label: 'Showjazz', dayTime: 'Lördag 10:00-10:30', level: '7-9 år' },
        { label: 'Barnbalett', dayTime: 'Lördag 10:30-11:00', location: 'Sal 1', level: '5-7 år' },
        { label: 'Dansmix', dayTime: 'Lördag 11:30-12:00', level: '5-7 år' },
      ],
    })

    expect(email.html).toContain('https://core.sollentunadansochscenskola.se/logo.png')
    expect(email.html).toContain('alt="Sollentuna Dans &amp; Scenskola"')
    expect(email.html).toContain('width="80"')
    expect(email.html).toContain('height="80"')
    expect(email.html).toContain('#F7F7F8')
    expect(email.html).toContain('#FFFFFF')
    expect(email.html).toContain('#ECECEF')
    expect(email.html).toContain('#FDF6F5')
    expect(email.html).toContain('#F4D1CE')
    expect(email.html).toContain('#DD5C86')
    expect(email.html).toContain('#18181B')
    expect(email.html).toContain('#52525B')
    expect(email.html.toUpperCase()).not.toContain('#CFDED2')
    expect(email.html.toUpperCase()).not.toContain('#A0C4B9')
    expect(email.html.toUpperCase()).not.toContain('#45ABA5')
    expect(email.html.toUpperCase()).not.toContain('#009399')
    expect(email.html).toContain('Elev')
    expect(email.html).toContain('Valda kurser och tider')
    expect(email.html).toContain('role="presentation"')
    expect(email.html).toContain('info@sollentunadansochscenskola.se')
    expect(email.html).toContain('https://www.sollentunadansochscenskola.se')
    expect(email.text).toContain('info@sollentunadansochscenskola.se')
    expect(email.text).toContain('https://www.sollentunadansochscenskola.se')
  })

  it('follows the Swedish copy rules', () => {
    const email = buildFormConfirmationEmail({
      formTitle: 'Öppet Hus VT27',
      participantName: 'Alex Andersson',
      courses: [{ label: 'Showjazz', dayTime: 'Lördag 10:00-10:30' }],
    })
    const copy = `${email.subject}\n${email.text}`

    expect(copy.toLowerCase()).not.toMatch(/\blek/)
    expect(email.html.toLowerCase()).not.toMatch(/\blek/)
    for (const line of email.text.split('\n')) {
      const trimmed = line.trim()
      if (
        !trimmed ||
        trimmed === 'Hej,' ||
        trimmed.startsWith('•') ||
        trimmed.startsWith('Vänliga') ||
        trimmed.startsWith('Sollentuna') ||
        trimmed.startsWith('info@') ||
        trimmed.startsWith('https://')
      ) continue
      expect(trimmed).toMatch(/^(Du|Ditt barn|Ni)\b/)
    }
  })

  it('formats course lines without empty parts', () => {
    expect(formatCourseLine({ label: 'Dansmix', dayTime: 'Lördag 11:30-12:00', location: null, level: '5-7 år' }))
      .toBe('Dansmix, Lördag 11:30-12:00, 5-7 år')
  })

  it('omits the courses section when no courses are selected', () => {
    const email = buildFormConfirmationEmail({
      formTitle: 'Öppet Hus VT27',
      participantName: 'Alex Andersson',
      courses: [],
    })

    expect(email.text).not.toContain('Du har valt följande kurser och tider:')
    expect(email.html).not.toContain('Valda kurser och tider')
  })
})
