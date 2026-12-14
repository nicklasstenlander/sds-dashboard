import { describe, expect, it } from 'vitest'
import type { Booking } from '../../src/types/cogwork'
import { EVENT_BLOCK_IDS_BY_CODE } from '../../src/config/cogwork'
import { bookingMatchesEventBlockId } from '../../src/utils/eventBlock'
import { blockIdToPeriodCode } from '../../src/utils/periods'
import { isStatisticalBooking } from '../../src/utils/courseMetrics'
import { computeRevenueKPIs } from '../../src/utils/revenue'
import {
  bookingsForTerm,
  buildRevenueComparison,
  buildTermSeries,
  countUnassignedBookings,
  percentDiff,
  previousTerm,
  resolveWeekZero,
  sameTermLastYear,
  valueAtWeek,
  weekIndex,
} from '../../src/utils/revenueComparison'

const HT26_ID = EVENT_BLOCK_IDS_BY_CODE.HT26
const VT26_ID = EVENT_BLOCK_IDS_BY_CODE.VT26
const HT25_ID = EVENT_BLOCK_IDS_BY_CODE.HT25

// eventId → termin, som Dashboard bygger från events-listan.
const EVENT_TERMS = new Map<string, string | null>([
  ['100', HT26_ID],
  ['101', HT26_ID],
  ['200', VT26_ID],
  ['300', HT25_ID],
])

let seq = 0
function booking(overrides: {
  eventId?: number
  eventCode?: string
  eventName?: string
  created?: string
  status?: string
  priceAgreed?: number
  paid?: boolean
  amountPaid?: number
} = {}): Booking {
  seq++
  return {
    key: `b${seq}`,
    id: seq,
    created: overrides.created ?? '2026-05-01 10:00:00',
    event: {
      id: overrides.eventId ?? 100,
      key: `e${overrides.eventId ?? 100}`,
      name: overrides.eventName ?? 'Jazz Nivå 1',
      code: overrides.eventCode,
    },
    status: { code: overrides.status ?? 'ACCEPTED' },
    payment: {
      priceAgreed: overrides.priceAgreed ?? 1000,
      paid: overrides.paid ?? false,
      amountPaid: overrides.amountPaid,
    } as Booking['payment'],
  }
}

/** Exakt samma kedja som Dashboard använder för KPI-kortet "Aviserat". */
function dashboardAviserat(bookings: Booking[], eventBlockId: string): number {
  const termBookings = bookings
    .filter((b) => bookingMatchesEventBlockId(b.event, eventBlockId, EVENT_TERMS, blockIdToPeriodCode(eventBlockId)))
    .filter(isStatisticalBooking)
  return computeRevenueKPIs(termBookings).aviserat
}

describe('terminlogik', () => {
  it('previousTerm för kända terminer', () => {
    expect(previousTerm('HT25')).toBe('VT25')
    expect(previousTerm('VT26')).toBe('HT25')
    expect(previousTerm('HT26')).toBe('VT26')
    expect(previousTerm('VT27')).toBe('HT26')
  })

  it('sameTermLastYear för kända terminer', () => {
    expect(sameTermLastYear('HT25')).toBe('HT24')
    expect(sameTermLastYear('VT26')).toBe('VT25')
    expect(sameTermLastYear('HT26')).toBe('HT25')
    expect(sameTermLastYear('VT27')).toBe('VT26')
  })

  it('okänd kod ger null', () => {
    for (const code of ['', 'Alla', '19459', 'ST26', 'HT2026']) {
      expect(previousTerm(code)).toBeNull()
      expect(sameTermLastYear(code)).toBeNull()
    }
  })

  it('årsskiftet runt 2000 hanteras', () => {
    expect(previousTerm('VT00')).toBeNull()
    expect(sameTermLastYear('HT00')).toBeNull()
    expect(previousTerm('VT10')).toBe('HT09')
  })
})

describe('veckor', () => {
  it('weekIndex räknar hela veckor från vecka 0 och aldrig negativt', () => {
    expect(weekIndex('2026-04-27', '2026-04-27')).toBe(0)
    expect(weekIndex('2026-05-03', '2026-04-27')).toBe(0)
    expect(weekIndex('2026-05-04', '2026-04-27')).toBe(1)
    expect(weekIndex('2026-05-18', '2026-04-27')).toBe(3)
    expect(weekIndex('2026-04-01', '2026-04-27')).toBe(0)
  })
})

describe('ackumulering', () => {
  const release = { HT26: '2026-04-27' }

  it('bokningar över tre veckor ger rätt kumulativa värden', () => {
    const bookings = [
      booking({ created: '2026-04-27 09:00:00', priceAgreed: 1000 }), // v0
      booking({ created: '2026-04-29T18:00:00', priceAgreed: 500 }), // v0
      booking({ created: '2026-05-05 12:00:00', priceAgreed: 2000 }), // v1
      booking({ created: '2026-05-12 12:00:00', priceAgreed: 300 }), // v2
    ]
    const series = buildTermSeries('HT26', bookings, { today: '2027-01-15', releaseDates: release })!
    expect(series.cumulative).toEqual([1500, 3500, 3800])
    expect(series.lastWeek).toBe(2)
    expect(series.ongoing).toBe(false)
  })

  it('bokningar före releasedatum hamnar i vecka 0', () => {
    const bookings = [
      booking({ created: '2026-03-15 09:00:00', priceAgreed: 700 }), // förtur
      booking({ created: '2026-04-20 09:00:00', priceAgreed: 300 }), // intern
      booking({ created: '2026-05-04 09:00:00', priceAgreed: 1000 }), // v1
    ]
    const series = buildTermSeries('HT26', bookings, { today: '2027-01-15', releaseDates: release })!
    expect(series.weekZero).toBe('2026-04-27')
    expect(series.weekZeroSource).toBe('release')
    expect(series.cumulative).toEqual([1000, 2000])
  })

  it('pågående termin slutar vid dagens vecka, inte vid terminens slut', () => {
    const bookings = [
      booking({ created: '2026-04-27 09:00:00', priceAgreed: 1000 }),
      booking({ created: '2026-05-05 09:00:00', priceAgreed: 1000 }),
    ]
    const series = buildTermSeries('HT26', bookings, { today: '2026-05-26', releaseDates: release })!
    expect(series.ongoing).toBe(true)
    expect(series.todayWeek).toBe(4)
    expect(series.lastWeek).toBe(4)
    expect(series.cumulative).toEqual([1000, 2000, 2000, 2000, 2000])
    expect(valueAtWeek(series, 4)).toBe(2000)
    expect(valueAtWeek(series, 5)).toBeUndefined()
  })

  it('avslutad termin behåller slutvärdet efter sista datapunkten', () => {
    const series = buildTermSeries('HT26', [booking({ created: '2026-05-05 09:00:00', priceAgreed: 900 })], {
      today: '2027-03-01',
      releaseDates: release,
    })!
    expect(series.lastWeek).toBe(1)
    expect(valueAtWeek(series, 10)).toBe(900)
  })
})

describe('filter', () => {
  it('avbokade, ej godkända och icke-statistiska bokningar räknas inte', () => {
    const bookings = [
      booking({ created: '2026-05-01', priceAgreed: 1000 }),
      booking({ created: '2026-05-01', priceAgreed: 5000, status: 'CANCELLED' }),
      booking({ created: '2026-05-01', priceAgreed: 7000, status: 'WAITING' }),
      booking({ created: '2026-05-01', priceAgreed: 9000, eventId: 101, eventName: 'Föreställning: Vårshow' }),
    ]
    const termBookings = bookingsForTerm(bookings, HT26_ID, EVENT_TERMS)
    expect(termBookings).toHaveLength(3) // föreställningen bort
    const series = buildTermSeries('HT26', termBookings, { today: '2027-01-15', releaseDates: { HT26: '2026-04-27' } })!
    expect(series.aviserat).toBe(1000)
    expect(series.cumulative.at(-1)).toBe(1000)
    expect(series.acceptedCount).toBe(1)
  })

  it('bokningar som inte hör till någon termin räknas separat', () => {
    const bookings = [
      booking({ eventId: 100 }),
      booking({ eventId: 999, eventCode: 'OKAND', created: '2024-01-10' }),
    ]
    expect(countUnassignedBookings(bookings, Object.values(EVENT_BLOCK_IDS_BY_CODE), EVENT_TERMS)).toBe(1)
  })
})

describe('avstämning mot KPI-kortet', () => {
  it('sista punkten på vald termins linje är lika med computeRevenueKPIs(...).aviserat', () => {
    const bookings = [
      booking({ created: '2026-03-30 08:00:00', priceAgreed: 1250 }), // före release
      booking({ created: '2026-04-27 08:00:00', priceAgreed: 2400, paid: true, amountPaid: 2400 }),
      booking({ created: '2026-05-10 08:00:00', priceAgreed: 1800 }),
      booking({ created: '2026-06-22 08:00:00', priceAgreed: 999 }),
      booking({ created: '2026-06-22 08:00:00', priceAgreed: 1500, status: 'CANCELLED' }),
      booking({ created: '2026-06-22 08:00:00', priceAgreed: 0 }),
      booking({ created: '', priceAgreed: 650 }), // saknar datum → vecka 0
      booking({ eventId: 101, eventName: 'Föreställning', priceAgreed: 4000 }),
      booking({ eventId: 555, eventCode: 'HT26-EXTRA', created: '2026-07-01', priceAgreed: 777 }), // fallback via kod
      booking({ eventId: 200, created: '2025-11-20', priceAgreed: 3000 }), // VT26
      booking({ eventId: 300, created: '2025-05-05', priceAgreed: 2000 }), // HT25
    ]
    const comparison = buildRevenueComparison({
      selectedCode: 'HT26',
      bookings,
      eventIdToBlockId: EVENT_TERMS,
      termIdByCode: EVENT_BLOCK_IDS_BY_CODE,
      today: '2026-12-14',
      releaseDates: { HT26: '2026-04-27' },
    })
    const selected = comparison.terms.find((t) => t.key === 'selected')!.series!
    const kpiAviserat = dashboardAviserat(bookings, HT26_ID)
    expect(kpiAviserat).toBe(1250 + 2400 + 1800 + 999 + 650 + 777)
    expect(selected.cumulative[selected.lastWeek]).toBe(kpiAviserat)
    expect(selected.aviserat).toBe(kpiAviserat)
    expect(selected.undatedCount).toBe(1)

    // Jämförelseterminerna stämmer också mot sina egna KPI-värden.
    const previous = comparison.terms.find((t) => t.key === 'previous')!
    const lastYear = comparison.terms.find((t) => t.key === 'lastYear')!
    expect(previous.code).toBe('VT26')
    expect(lastYear.code).toBe('HT25')
    expect(previous.series!.cumulative.at(-1)).toBe(dashboardAviserat(bookings, VT26_ID))
    expect(lastYear.series!.cumulative.at(-1)).toBe(dashboardAviserat(bookings, HT25_ID))
  })

  it('jämförelsetermin utan data saknar serie', () => {
    const comparison = buildRevenueComparison({
      selectedCode: 'HT25',
      bookings: [booking({ eventId: 300, created: '2025-05-05' })],
      eventIdToBlockId: EVENT_TERMS,
      termIdByCode: EVENT_BLOCK_IDS_BY_CODE,
      today: '2026-12-14',
      releaseDates: {},
    })
    expect(comparison.terms.map((t) => [t.code, t.series != null])).toEqual([
      ['HT25', true],
      ['VT25', false],
      ['HT24', false],
    ])
  })
})

describe('fallback utan releasedatum', () => {
  it('vecka 0 är terminens första godkända bokning', () => {
    const bookings = [
      booking({ created: '2025-11-03 10:00:00', status: 'CANCELLED' }), // räknas inte som start
      booking({ created: '2025-11-10 10:00:00', priceAgreed: 1000 }),
      booking({ created: '2025-11-12 10:00:00', priceAgreed: 500 }),
      booking({ created: '2025-11-24 10:00:00', priceAgreed: 200 }),
    ]
    expect(resolveWeekZero('VT26', bookings, {})).toEqual({ date: '2025-11-10', source: 'firstBooking' })
    const series = buildTermSeries('VT26', bookings, { today: '2026-12-14', releaseDates: {} })!
    expect(series.weekZero).toBe('2025-11-10')
    expect(series.cumulative).toEqual([1500, 1500, 1700])
  })
})

describe('standardkonfiguration', () => {
  it('utan manuella releasedatum är vecka 0 första bekräftade bokningen', () => {
    const bookings = [
      booking({ created: '2026-04-20 10:00:00', status: 'WAITING' }),
      booking({ created: '2026-04-22 10:00:00', priceAgreed: 1000 }),
    ]
    expect(resolveWeekZero('HT26', bookings)).toEqual({ date: '2026-04-22', source: 'firstBooking' })
  })
})

describe('procent', () => {
  it('matchar exemplet i ordern', () => {
    expect(percentDiff(412300, 389100)).toBe(6)
    expect(percentDiff(412300, 351800)).toBe(17)
    expect(percentDiff(100, 0)).toBeNull()
  })
})
