import type { Booking } from '../types/cogwork'
import { TERM_RELEASE_DATES } from '../config/cogwork'
import { bookingMatchesEventBlockId } from './eventBlock'
import { blockIdToPeriodCode, isPeriodCode } from './periods'
import { bookingTicketQuantity, isAcceptedBooking, isStatisticalBooking } from './courseMetrics'
import { computeRevenueKPIs } from './revenue'

// ---------------------------------------------------------------------------
// Terminlogik
// ---------------------------------------------------------------------------

function parseTerm(code: string): { term: 'HT' | 'VT'; year: number } | null {
  if (!isPeriodCode(code)) return null
  return { term: code.slice(0, 2) as 'HT' | 'VT', year: Number(code.slice(2)) }
}

function formatTerm(term: 'HT' | 'VT', year: number): string | null {
  if (year < 0 || year > 99) return null
  return `${term}${String(year).padStart(2, '0')}`
}

/** Närmast föregående termin: HT26 → VT26, VT27 → HT26. null för okänd kod. */
export function previousTerm(code: string): string | null {
  const p = parseTerm(code)
  if (!p) return null
  return p.term === 'HT' ? formatTerm('VT', p.year) : formatTerm('HT', p.year - 1)
}

/** Samma termintyp ett år tidigare: HT26 → HT25, VT27 → VT26. null för okänd kod. */
export function sameTermLastYear(code: string): string | null {
  const p = parseTerm(code)
  if (!p) return null
  return formatTerm(p.term, p.year - 1)
}

/** Sista kalenderdagen terminen räknas som pågående (VT t.o.m. 30 juni, HT t.o.m. 31 dec). */
function termEndDate(code: string): string | null {
  const p = parseTerm(code)
  if (!p) return null
  const year = 2000 + p.year
  return p.term === 'HT' ? `${year}-12-31` : `${year}-06-30`
}

// ---------------------------------------------------------------------------
// Urval
// ---------------------------------------------------------------------------

/**
 * Terminens bokningar med exakt samma urval som Dashboardens KPI-kort när en
 * termin är vald: bookingMatchesEventBlockId + isStatisticalBooking.
 */
export function bookingsForTerm(
  bookings: Booking[],
  eventBlockId: string,
  eventIdToBlockId: Map<string, string | null>,
): Booking[] {
  const fallbackPeriodCode = blockIdToPeriodCode(eventBlockId)
  return bookings
    .filter((b) => bookingMatchesEventBlockId(b.event, eventBlockId, eventIdToBlockId, fallbackPeriodCode))
    .filter(isStatisticalBooking)
}

/** Statistiska bokningar som inte hör till någon av de givna terminerna. */
export function countUnassignedBookings(
  bookings: Booking[],
  eventBlockIds: string[],
  eventIdToBlockId: Map<string, string | null>,
): number {
  return bookings
    .filter(isStatisticalBooking)
    .filter((b) => !eventBlockIds.some((id) =>
      bookingMatchesEventBlockId(b.event, id, eventIdToBlockId, blockIdToPeriodCode(id)),
    ))
    .length
}

// ---------------------------------------------------------------------------
// Veckor
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000

function dateOnly(value: string | undefined): string | null {
  const d = value?.slice(0, 10)
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null
}

function dayNumber(date: string): number {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / DAY_MS
}

/** Vecka relativt vecka 0 (0, 1, 2 …). Datum före vecka 0 räknas som vecka 0. */
export function weekIndex(date: string, weekZero: string): number {
  return Math.max(0, Math.floor((dayNumber(date) - dayNumber(weekZero)) / 7))
}

export type WeekZeroSource = 'release' | 'firstBooking'

/**
 * Vecka 0 för terminen: releasedatum från TERM_RELEASE_DATES, annars den
 * tidigaste `created` bland terminens godkända bokningar.
 */
export function resolveWeekZero(
  code: string,
  termBookings: Booking[],
  releaseDates: Record<string, string> = TERM_RELEASE_DATES,
): { date: string; source: WeekZeroSource } | null {
  const release = dateOnly(releaseDates[code])
  if (release) return { date: release, source: 'release' }
  let first: string | null = null
  for (const b of termBookings) {
    if (!isAcceptedBooking(b)) continue
    const d = dateOnly(b.created)
    if (d && (!first || d < first)) first = d
  }
  return first ? { date: first, source: 'firstBooking' } : null
}

// ---------------------------------------------------------------------------
// Serie per termin
// ---------------------------------------------------------------------------

export interface TermSeries {
  code: string
  weekZero: string
  weekZeroSource: WeekZeroSource
  /** Ackumulerat aviserat belopp, index = vecka, 0 … lastWeek. */
  cumulative: number[]
  lastWeek: number
  /** Terminen pågår idag: linjen slutar vid dagens vecka. */
  ongoing: boolean
  /** Dagens vecka relativt terminens vecka 0 (bara när terminen pågår). */
  todayWeek: number | null
  aviserat: number
  mottaget: number
  /** Godkända platser, samma räkning som "Antagna" på Dashboard. */
  acceptedCount: number
  /** Bokningar som saknar giltigt `created` och därför lagts i vecka 0. */
  undatedCount: number
}

export interface SeriesOptions {
  /** Dagens datum, YYYY-MM-DD (lokal tid). */
  today: string
  releaseDates?: Record<string, string>
}

/**
 * Ackumulerat aviserat per vecka för en termins (redan filtrerade) bokningar.
 * Belopp = payment.priceAgreed för godkända bokningar, exakt som
 * computeRevenueKPIs räknar "Aviserat". Returnerar null om terminen saknar data.
 */
export function buildTermSeries(code: string, termBookings: Booking[], options: SeriesOptions): TermSeries | null {
  const accepted = termBookings.filter(isAcceptedBooking)
  if (accepted.length === 0) return null
  const zero = resolveWeekZero(code, termBookings, options.releaseDates ?? TERM_RELEASE_DATES)
  if (!zero) return null

  const perWeek = new Map<number, number>()
  let lastBookingWeek = 0
  let undatedCount = 0
  for (const b of accepted) {
    const amount = b.payment?.priceAgreed
    const d = dateOnly(b.created)
    const week = d ? weekIndex(d, zero.date) : 0
    if (!d) undatedCount++
    if (week > lastBookingWeek) lastBookingWeek = week
    if (amount) perWeek.set(week, (perWeek.get(week) ?? 0) + amount)
  }

  const end = termEndDate(code)
  const ongoing = Boolean(end && options.today >= zero.date && options.today <= end)
  const todayWeek = ongoing ? weekIndex(options.today, zero.date) : null
  const lastWeek = todayWeek != null ? Math.max(todayWeek, lastBookingWeek) : lastBookingWeek

  const cumulative: number[] = []
  let running = 0
  for (let w = 0; w <= lastWeek; w++) {
    running += perWeek.get(w) ?? 0
    cumulative.push(running)
  }

  const kpi = computeRevenueKPIs(termBookings)
  return {
    code,
    weekZero: zero.date,
    weekZeroSource: zero.source,
    cumulative,
    lastWeek,
    ongoing,
    todayWeek,
    aviserat: kpi.aviserat,
    mottaget: kpi.mottaget,
    acceptedCount: accepted.reduce((sum, b) => sum + bookingTicketQuantity(b), 0),
    undatedCount,
  }
}

/**
 * Ackumulerat aviserat vid en viss vecka. Efter terminens sista datapunkt
 * gäller slutvärdet, utom för en pågående termin (framtiden är okänd → undefined).
 */
export function valueAtWeek(series: TermSeries | null | undefined, week: number): number | undefined {
  if (!series) return undefined
  if (week > series.lastWeek) return series.ongoing ? undefined : series.cumulative[series.lastWeek]
  return series.cumulative[Math.max(0, week)]
}

/** Vald termins förändring mot en jämförelse i hela procent, t.ex. +6. null om jämförelsen är 0. */
export function percentDiff(selected: number | undefined, comparison: number | undefined): number | null {
  if (selected == null || comparison == null || comparison === 0) return null
  return Math.round(((selected - comparison) / comparison) * 100)
}

// ---------------------------------------------------------------------------
// Hela jämförelsen
// ---------------------------------------------------------------------------

export type ComparisonKey = 'selected' | 'previous' | 'lastYear'

export interface ComparisonPoint {
  week: number
  selected?: number
  previous?: number
  lastYear?: number
}

export interface ComparisonTerm {
  key: ComparisonKey
  code: string
  series: TermSeries | null
}

export interface RevenueComparison {
  terms: ComparisonTerm[]
  points: ComparisonPoint[]
  maxWeek: number
  /** Veckan "idag"-raden avser: dagens vecka om vald termin pågår, annars dess sista vecka. */
  referenceWeek: number | null
  /** Statistiska bokningar som inte kunde knytas till någon känd termin. */
  unassignedCount: number
}

export interface ComparisonInput extends SeriesOptions {
  selectedCode: string
  bookings: Booking[]
  eventIdToBlockId: Map<string, string | null>
  /** Periodkod → eventBlock-id för alla kända terminer. */
  termIdByCode: Record<string, string>
}

export function buildRevenueComparison(input: ComparisonInput): RevenueComparison {
  const codes: [ComparisonKey, string | null][] = [
    ['selected', input.selectedCode],
    ['previous', previousTerm(input.selectedCode)],
    ['lastYear', sameTermLastYear(input.selectedCode)],
  ]

  const terms: ComparisonTerm[] = codes
    .filter((entry): entry is [ComparisonKey, string] => entry[1] != null)
    .map(([key, code]) => {
      const blockId = input.termIdByCode[code]
      const series = blockId
        ? buildTermSeries(code, bookingsForTerm(input.bookings, blockId, input.eventIdToBlockId), input)
        : null
      return { key, code, series }
    })

  const maxWeek = Math.max(0, ...terms.map((t) => t.series?.lastWeek ?? 0))
  const points: ComparisonPoint[] = []
  for (let week = 0; week <= maxWeek; week++) {
    const point: ComparisonPoint = { week }
    for (const t of terms) {
      if (t.series && week <= t.series.lastWeek) point[t.key] = t.series.cumulative[week]
    }
    points.push(point)
  }

  const selected = terms.find((t) => t.key === 'selected')?.series ?? null
  const referenceWeek = selected ? (selected.todayWeek ?? selected.lastWeek) : null

  return {
    terms,
    points,
    maxWeek,
    referenceWeek,
    unassignedCount: countUnassignedBookings(input.bookings, Object.values(input.termIdByCode), input.eventIdToBlockId),
  }
}
