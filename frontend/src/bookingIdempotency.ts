import { useCallback, useEffect, useRef } from 'react'
import {
  formatDecimalPrice,
  formatMinorUnitsToDecimal,
  parseDecimalPriceToMinorUnits,
} from './formatting'

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'
const MAX_IDEMPOTENCY_KEY_LENGTH = 128

export interface BookingPurchaseIntent {
  eventId: number
  quantity: number
  expectedTicketPrice: string
  expectedVenue?: string
  expectedStartsAt?: string
}

export interface PendingPurchaseSummary {
  eventId: number
  quantity: number
  normalizedExpectedPrice: string
  expectedVenue: string
  expectedStartsAt: string
  normalizedExpectedStartsAt: string
}

export interface BookingIdempotencyController {
  getOrCreateIdempotencyKey: (intent: BookingPurchaseIntent) => string
  getPendingPurchase: (eventId: number) => PendingPurchaseSummary | null
  clearIdempotencyKey: (expectedKey?: string) => void
}

interface PendingPurchaseKeyRecord {
  sessionKey: string
  eventId: number
  quantity: number
  normalizedExpectedPrice: string
  expectedVenue: string
  expectedStartsAt: string
  normalizedExpectedStartsAt: string
  key: string
}

/**
 * Generates a cryptographically random UUID v4 idempotency key within backend header bounds.
 */
export function generateIdempotencyKey(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === 'function') {
    const generated = cryptoApi.randomUUID()
    if (generated.length >= 1 && generated.length <= MAX_IDEMPOTENCY_KEY_LENGTH && generated.trim().length > 0) {
      return generated
    }
  }

  if (cryptoApi !== undefined && typeof cryptoApi.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    cryptoApi.getRandomValues(bytes)
    // RFC 4122 version 4 UUID variant and version bits
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  throw new Error('Secure Web Crypto random generation is required to create an idempotency key.')
}

/**
 * Normalizes a decimal ticket price into canonical two-decimal form for purchase intent matching.
 */
export function normalizePurchaseExpectedPrice(ticketPrice: string | number): string {
  const minorUnits = parseDecimalPriceToMinorUnits(ticketPrice)
  if (minorUnits !== null) {
    return formatMinorUnitsToDecimal(minorUnits)
  }
  return formatDecimalPrice(ticketPrice)
}

/**
 * Normalizes an ISO-8601 start timestamp into canonical UTC form for equivalent schedule matching.
 */
export function normalizePurchaseStartsAt(startsAt: string): string {
  const trimmed = startsAt.trim()
  if (trimmed === '') {
    return ''
  }
  const parsedMs = Date.parse(trimmed)
  return Number.isFinite(parsedMs) ? new Date(parsedMs).toISOString() : trimmed
}

/**
 * Returns true when a booking response payload carries a valid persisted integer booking ID.
 */
export function isValidBookingId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/**
 * Identifies HTTP status codes whose booking persistence outcome is ambiguous so the active key
 * can be retained for a manual customer retry.
 */
export function isAmbiguousBookingOutcomeStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500 || (status >= 200 && status < 300 && status !== 201)
}

/**
 * Distinguishes a backend idempotency-key mismatch conflict from price or seat conflicts.
 */
export function isIdempotencyKeyConflictDetail(detail: string): boolean {
  return /idempotency[-_\s]?key/i.test(detail)
}

/**
 * Stores an in-memory per-session pending booking key, reusing it across unchanged manual retries
 * and generating a new key whenever session, event, quantity, or normalized price changes.
 */
export function useBookingIdempotencyKey(sessionKey: string): BookingIdempotencyController {
  const pendingKeyRef = useRef<PendingPurchaseKeyRecord | null>(null)

  const clearIdempotencyKey = useCallback((expectedKey?: string) => {
    if (expectedKey === undefined || pendingKeyRef.current?.key === expectedKey) {
      pendingKeyRef.current = null
    }
  }, [])

  useEffect(() => {
    pendingKeyRef.current = null
    return () => {
      pendingKeyRef.current = null
    }
  }, [sessionKey])

  const getOrCreateIdempotencyKey = useCallback(
    (intent: BookingPurchaseIntent): string => {
      if (sessionKey.length === 0) {
        return generateIdempotencyKey()
      }

      const normalizedExpectedPrice = normalizePurchaseExpectedPrice(intent.expectedTicketPrice)
      const expectedVenue = intent.expectedVenue ?? ''
      const expectedStartsAt = intent.expectedStartsAt ?? ''
      const normalizedExpectedStartsAt = normalizePurchaseStartsAt(expectedStartsAt)
      const existing = pendingKeyRef.current

      if (
        existing !== null &&
        existing.sessionKey === sessionKey &&
        existing.eventId === intent.eventId &&
        existing.quantity === intent.quantity &&
        existing.normalizedExpectedPrice === normalizedExpectedPrice &&
        existing.expectedVenue === expectedVenue &&
        existing.normalizedExpectedStartsAt === normalizedExpectedStartsAt
      ) {
        return existing.key
      }

      const nextKey = generateIdempotencyKey()
      pendingKeyRef.current = {
        sessionKey,
        eventId: intent.eventId,
        quantity: intent.quantity,
        normalizedExpectedPrice,
        expectedVenue,
        expectedStartsAt,
        normalizedExpectedStartsAt,
        key: nextKey,
      }
      return nextKey
    },
    [sessionKey],
  )

  const getPendingPurchase = useCallback(
    (eventId: number): PendingPurchaseSummary | null => {
      if (sessionKey.length === 0) {
        return null
      }
      const existing = pendingKeyRef.current
      if (
        existing === null ||
        existing.sessionKey !== sessionKey ||
        existing.eventId !== eventId
      ) {
        return null
      }
      return {
        eventId: existing.eventId,
        quantity: existing.quantity,
        normalizedExpectedPrice: existing.normalizedExpectedPrice,
        expectedVenue: existing.expectedVenue,
        expectedStartsAt: existing.expectedStartsAt,
        normalizedExpectedStartsAt: existing.normalizedExpectedStartsAt,
      }
    },
    [sessionKey],
  )

  return {
    getOrCreateIdempotencyKey,
    getPendingPurchase,
    clearIdempotencyKey,
  }
}

