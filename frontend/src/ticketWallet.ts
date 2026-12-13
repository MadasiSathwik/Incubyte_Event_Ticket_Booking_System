import { hasEventStarted } from './eventAvailability'
import {
  formatIndianDecimalPrice,
  parseDecimalPriceToMinorUnits,
} from './formatting'

export type TicketWalletFilter = 'all' | 'upcoming' | 'past' | 'cancelled'

export type TicketPresentationKind = 'confirmed' | 'past' | 'cancelled'

export interface CustomerBookingRecord {
  id: number
  event_id: number
  tickets: number
  total_price: string | number
  booked_at: string
  status: string
  event_code?: string
  event_name?: string
  category?: string
  venue?: string
  starts_at?: string
  can_cancel?: boolean
}

export interface TicketFilterCounts {
  all: number
  upcoming: number
  past: number
  cancelled: number
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string'
}

/**
 * Validates customer booking payloads for both expanded (`include_event=true`)
 * and basic legacy response shapes.
 */
export function isCustomerBookingRecord(value: unknown): value is CustomerBookingRecord {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const candidate = value as Record<string, unknown>
  const hasBaseFields =
    typeof candidate.id === 'number' &&
    typeof candidate.event_id === 'number' &&
    typeof candidate.tickets === 'number' &&
    (typeof candidate.total_price === 'string' || typeof candidate.total_price === 'number') &&
    typeof candidate.booked_at === 'string' &&
    typeof candidate.status === 'string'

  if (!hasBaseFields) {
    return false
  }

  return (
    isOptionalString(candidate.event_code) &&
    isOptionalString(candidate.event_name) &&
    isOptionalString(candidate.category) &&
    isOptionalString(candidate.venue) &&
    isOptionalString(candidate.starts_at) &&
    (candidate.can_cancel === undefined || typeof candidate.can_cancel === 'boolean')
  )
}

export function isBookingCancelled(booking: CustomerBookingRecord): boolean {
  return booking.status.trim().toLowerCase() === 'cancelled'
}

export function isBookingConfirmed(booking: CustomerBookingRecord): boolean {
  return booking.status.trim().toLowerCase() === 'confirmed'
}

export function hasExpandedBookingDetails(booking: CustomerBookingRecord): boolean {
  return (
    typeof booking.event_name === 'string' ||
    typeof booking.starts_at === 'string' ||
    typeof booking.can_cancel === 'boolean'
  )
}

/**
 * Classifies a booking for both filter tabs and card visual presentation.
 * Cancelled records always belong to Cancelled regardless of event date.
 */
export function classifyBooking(
  booking: CustomerBookingRecord,
  nowMs: number = Date.now(),
): TicketPresentationKind {
  if (isBookingCancelled(booking)) {
    return 'cancelled'
  }

  if (typeof booking.starts_at === 'string' && hasEventStarted(booking.starts_at, nowMs)) {
    return 'past'
  }

  return 'confirmed'
}

/**
 * Determines whether cancellation may be requested for a booking.
 * Expanded payloads require confirmed status, `can_cancel === true`, and a future event start time.
 * Basic legacy payloads without event metadata preserve confirmed cancellation compatibility.
 */
export function isBookingCancellable(
  booking: CustomerBookingRecord,
  nowMs: number = Date.now(),
  locallyBlockedIds?: ReadonlySet<number>,
): boolean {
  if (locallyBlockedIds?.has(booking.id)) {
    return false
  }

  if (!isBookingConfirmed(booking)) {
    return false
  }

  if (booking.can_cancel === false) {
    return false
  }

  if (typeof booking.starts_at === 'string' && hasEventStarted(booking.starts_at, nowMs)) {
    return false
  }

  if (hasExpandedBookingDetails(booking) && booking.can_cancel !== true) {
    return false
  }

  return true
}

export function getTicketFilterCounts(
  bookings: readonly CustomerBookingRecord[],
  nowMs: number = Date.now(),
): TicketFilterCounts {
  const counts: TicketFilterCounts = {
    all: bookings.length,
    upcoming: 0,
    past: 0,
    cancelled: 0,
  }

  for (const booking of bookings) {
    const classification = classifyBooking(booking, nowMs)
    if (classification === 'cancelled') {
      counts.cancelled += 1
    } else if (classification === 'past') {
      counts.past += 1
    } else {
      counts.upcoming += 1
    }
  }

  return counts
}

export function filterBookings(
  bookings: readonly CustomerBookingRecord[],
  filter: TicketWalletFilter,
  nowMs: number = Date.now(),
): CustomerBookingRecord[] {
  if (filter === 'all') {
    return [...bookings]
  }

  return bookings.filter((booking) => {
    const classification = classifyBooking(booking, nowMs)
    if (filter === 'upcoming') {
      return classification === 'confirmed'
    }
    if (filter === 'past') {
      return classification === 'past'
    }
    return classification === 'cancelled'
  })
}

/**
 * Finds the earliest future `starts_at` timestamp among confirmed bookings so the wallet
 * can schedule a single boundary timer without polling.
 */
export function getNextStartBoundaryMs(
  bookings: readonly CustomerBookingRecord[],
  nowMs: number = Date.now(),
): number | null {
  let earliestMs: number | null = null

  for (const booking of bookings) {
    if (!isBookingConfirmed(booking) || typeof booking.starts_at !== 'string') {
      continue
    }

    const startMs = Date.parse(booking.starts_at)
    if (Number.isNaN(startMs) || startMs <= nowMs) {
      continue
    }

    if (earliestMs === null || startMs < earliestMs) {
      earliestMs = startMs
    }
  }

  return earliestMs
}

export function formatTicketQuantity(tickets: number): string {
  return `${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}`
}

export function formatTicketTotalDisplay(totalPrice: string | number): string {
  if (parseDecimalPriceToMinorUnits(totalPrice) === 0n) {
    return 'Free admission'
  }
  return `₹${formatIndianDecimalPrice(totalPrice)}`
}
