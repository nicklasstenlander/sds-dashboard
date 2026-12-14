import type { Booking } from '../types/cogwork'
import { isAcceptedBooking } from './courseMetrics'

/**
 * Intäkts-KPI:n på Dashboard ("Betalning"-kortet).
 * Mottaget: betalt belopp för betalda bokningar.
 * Aviserat: överenskommet pris (priceAgreed) för godkända bokningar.
 */
export function computeRevenueKPIs(bookings: Booking[]) {
  let mottaget = 0
  let aviserat = 0
  for (const b of bookings) {
    if (b.payment?.paid === true && b.payment.amountPaid)
      mottaget += b.payment.amountPaid
    if (b.payment?.priceAgreed && isAcceptedBooking(b))
      aviserat += b.payment.priceAgreed
  }
  return { mottaget, aviserat }
}
