import { formatLocalDateTime, parseDecimalPriceToMinorUnits } from './formatting'
import type { EventReleaseStatus, UpcomingEvent } from './UpcomingEventsDashboard'

const LIMITED_SEAT_THRESHOLD = 10

export type CustomerAvailabilityKind =
  | 'scheduled'
  | 'released'
  | 'limited'
  | 'sold_out'
  | 'booking_closed'

export interface CustomerEventAvailability {
  kind: CustomerAvailabilityKind
  releaseStatus: EventReleaseStatus
  bookingOpensAt: string | null
  bookingOpensAtMs: number | null
  formattedReleaseDateTime: string | null
  countdownLabel: string | null
  canBook: boolean
  isScheduled: boolean
  isSoldOut: boolean
  isStarted: boolean
  isLimited: boolean
  isFree: boolean
}

export function hasEventStarted(startsAt: string, nowMs: number = Date.now()): boolean {
  const timestamp = Date.parse(startsAt)
  return Number.isNaN(timestamp) ? false : timestamp <= nowMs
}

export function isFreeTicketPrice(ticketPrice: string | number): boolean {
  return parseDecimalPriceToMinorUnits(ticketPrice) === 0n
}

export function parseReleaseTimestampMs(bookingOpensAt: string | null | undefined): number | null {
  if (typeof bookingOpensAt !== 'string' || bookingOpensAt.trim().length === 0) {
    return null
  }
  const timestamp = Date.parse(bookingOpensAt)
  return Number.isNaN(timestamp) ? null : timestamp
}

export function isReleaseNotOpenConflictDetail(detail: string): boolean {
  return /ticket sales have not opened|sales have not opened/i.test(detail)
}

export function formatReleaseCountdown(targetMs: number, nowMs: number = Date.now()): string {
  const remainingMs = targetMs - nowMs
  if (remainingMs <= 0) {
    return 'Opening soon — confirming availability'
  }

  const totalSeconds = Math.floor(remainingMs / 1000)
  if (totalSeconds <= 0) {
    return '1s'
  }

  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60
  const pad2 = (value: number) => String(value).padStart(2, '0')

  if (days > 0) {
    return `${days}d ${pad2(hours)}h ${pad2(minutes)}m`
  }
  if (hours > 0) {
    return `${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`
  }
  if (minutes > 0) {
    return `${pad2(minutes)}m ${pad2(seconds)}s`
  }
  return `${seconds}s`
}

/**
 * Derives customer-facing availability, countdowns, scarcity, free-admission flags,
 * and booking eligibility using server release_status as the scheduling authority.
 */
export function getCustomerEventAvailability(
  event: UpcomingEvent,
  nowMs: number = Date.now(),
): CustomerEventAvailability {
  const rawBookingOpensAt =
    typeof event.booking_opens_at === 'string' && event.booking_opens_at.trim().length > 0
      ? event.booking_opens_at
      : null
  const bookingOpensAtMs = parseReleaseTimestampMs(rawBookingOpensAt)

  let releaseStatus: EventReleaseStatus = 'released'
  if (event.release_status === 'scheduled' || event.release_status === 'released') {
    releaseStatus = event.release_status
  } else if (bookingOpensAtMs !== null && bookingOpensAtMs > nowMs) {
    // Fallback for responses supplying a future booking_opens_at without explicit release_status.
    releaseStatus = 'scheduled'
  }

  const isScheduled = releaseStatus === 'scheduled'
  const isStarted = hasEventStarted(event.starts_at, nowMs)
  const isSoldOut = event.seats_available <= 0
  const isFree = isFreeTicketPrice(event.ticket_price)
  const isLimited =
    !isScheduled &&
    !isStarted &&
    event.seats_available > 0 &&
    event.seats_available <= LIMITED_SEAT_THRESHOLD

  let kind: CustomerAvailabilityKind = 'released'
  if (isStarted) {
    kind = 'booking_closed'
  } else if (isScheduled) {
    kind = 'scheduled'
  } else if (isSoldOut) {
    kind = 'sold_out'
  } else if (isLimited) {
    kind = 'limited'
  }

  const formattedReleaseDateTime =
    rawBookingOpensAt !== null ? formatLocalDateTime(rawBookingOpensAt) : null
  const countdownLabel =
    isScheduled && !isStarted && bookingOpensAtMs !== null
      ? formatReleaseCountdown(bookingOpensAtMs, nowMs)
      : null

  return {
    kind,
    releaseStatus,
    bookingOpensAt: rawBookingOpensAt,
    bookingOpensAtMs,
    formattedReleaseDateTime,
    countdownLabel,
    canBook: !isScheduled && !isStarted && !isSoldOut,
    isScheduled,
    isSoldOut,
    isStarted,
    isLimited,
    isFree,
  }
}

