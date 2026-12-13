import { useCallback, useEffect, useRef, useState } from 'react'
import {
  clearCustomerRecoveryStorage,
  loadCustomerRecoveryRecords,
  normalizeRecoveryCustomerEmail,
  type PersistedBookingRecoveryRecord,
  removeCustomerRecoveryRecord,
  upsertCustomerRecoveryRecord,
} from './bookingRecoveryStorage'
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
  eventName?: string
  eventCategory?: string
  eventCode?: string
}

export interface PendingPurchaseSummary {
  eventId: number
  quantity: number
  normalizedExpectedPrice: string
  expectedVenue: string
  expectedStartsAt: string
  normalizedExpectedStartsAt: string
}

export interface ClearIdempotencyKeyOptions {
  onlyIfInFlight?: boolean
}

export interface BookingIdempotencyController {
  getOrCreateIdempotencyKey: (intent: BookingPurchaseIntent) => string
  getPendingPurchase: (eventId: number) => PendingPurchaseSummary | null
  clearIdempotencyKey: (expectedKey?: string, options?: ClearIdempotencyKeyOptions) => void
  markIdempotencyKeyAmbiguous?: (expectedKey: string) => void
  pendingRecoveries?: PersistedBookingRecoveryRecord[]
  storageUnavailable?: boolean
}

interface PendingPurchaseKeyRecord extends PersistedBookingRecoveryRecord {
  sessionKey: string
  normalizedExpectedPrice: string
  normalizedExpectedStartsAt: string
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

function toInternalRecord(
  sessionKey: string,
  persisted: PersistedBookingRecoveryRecord,
): PendingPurchaseKeyRecord {
  return {
    ...persisted,
    sessionKey,
    normalizedExpectedPrice: normalizePurchaseExpectedPrice(persisted.expectedTicketPrice),
    normalizedExpectedStartsAt: normalizePurchaseStartsAt(persisted.expectedStartsAt),
  }
}

function toPersistedRecord(record: PendingPurchaseKeyRecord): PersistedBookingRecoveryRecord {
  return {
    customerEmail: record.customerEmail,
    idempotencyKey: record.idempotencyKey,
    eventId: record.eventId,
    eventName: record.eventName,
    eventCategory: record.eventCategory,
    eventCode: record.eventCode,
    quantity: record.quantity,
    expectedTicketPrice: record.expectedTicketPrice,
    expectedVenue: record.expectedVenue,
    expectedStartsAt: record.expectedStartsAt,
    createdAt: record.createdAt,
    outcomeStatus: record.outcomeStatus,
  }
}

/**
 * Stores pending booking attempts per verified customer session with sessionStorage persistence
 * for ambiguous network failures across refreshes and an automatic in-memory fallback.
 */
export function useBookingIdempotencyKey(
  sessionKey: string,
  customerEmail = '',
): BookingIdempotencyController {
  const normalizedCustomerEmail = normalizeRecoveryCustomerEmail(customerEmail)
  const sessionKeyRef = useRef(sessionKey)
  const normalizedCustomerEmailRef = useRef(normalizedCustomerEmail)
  sessionKeyRef.current = sessionKey
  normalizedCustomerEmailRef.current = normalizedCustomerEmail

  const pendingRecordsRef = useRef<PendingPurchaseKeyRecord[]>([])
  const [pendingRecoveries, setPendingRecoveries] = useState<PersistedBookingRecoveryRecord[]>([])
  const [storageUnavailable, setStorageUnavailable] = useState(false)

  const syncPublishedRecoveries = useCallback((records: PendingPurchaseKeyRecord[]) => {
    setPendingRecoveries(
      records
        .filter((record) => record.outcomeStatus === 'ambiguous')
        .map(toPersistedRecord),
    )
  }, [])

  useEffect(() => {
    if (sessionKey === '') {
      pendingRecordsRef.current = []
      setPendingRecoveries([])
      setStorageUnavailable(false)
      return
    }

    if (normalizedCustomerEmail === '') {
      pendingRecordsRef.current = []
      setPendingRecoveries([])
      return
    }

    const loaded = loadCustomerRecoveryRecords(normalizedCustomerEmail)
    const internalRecords = loaded.records.map((record) => toInternalRecord(sessionKey, record))
    pendingRecordsRef.current = internalRecords
    syncPublishedRecoveries(internalRecords)
    setStorageUnavailable(loaded.storageUnavailable)

    return () => {
      pendingRecordsRef.current = []
    }
  }, [normalizedCustomerEmail, sessionKey, syncPublishedRecoveries])

  const clearIdempotencyKey = useCallback(
    (expectedKey?: string, options?: ClearIdempotencyKeyOptions) => {
      if (expectedKey === undefined) {
        pendingRecordsRef.current = []
        setPendingRecoveries([])
        return
      }

      const onlyIfInFlight = options?.onlyIfInFlight === true
      const targetRecord =
        pendingRecordsRef.current.find((record) => record.idempotencyKey === expectedKey) ?? null
      if (onlyIfInFlight && targetRecord?.outcomeStatus === 'ambiguous') {
        return
      }

      const nextRecords = pendingRecordsRef.current.filter(
        (record) => record.idempotencyKey !== expectedKey,
      )
      pendingRecordsRef.current = nextRecords
      syncPublishedRecoveries(nextRecords)

      const activeCustomerEmail = normalizedCustomerEmailRef.current
      if (activeCustomerEmail !== '') {
        const result = removeCustomerRecoveryRecord(activeCustomerEmail, expectedKey)
        if (result.storageUnavailable) {
          setStorageUnavailable(true)
        }
      }
    },
    [syncPublishedRecoveries],
  )

  const markIdempotencyKeyAmbiguous = useCallback(
    (expectedKey: string) => {
      let targetRecord: PendingPurchaseKeyRecord | null = null
      const nextRecords = pendingRecordsRef.current.map((record) => {
        if (record.idempotencyKey !== expectedKey) {
          return record
        }
        const updated: PendingPurchaseKeyRecord = {
          ...record,
          outcomeStatus: 'ambiguous',
        }
        targetRecord = updated
        return updated
      })

      pendingRecordsRef.current = nextRecords
      syncPublishedRecoveries(nextRecords)

      const activeCustomerEmail = normalizedCustomerEmailRef.current
      if (targetRecord !== null && activeCustomerEmail !== '') {
        const result = upsertCustomerRecoveryRecord(
          activeCustomerEmail,
          toPersistedRecord(targetRecord),
        )
        if (result.storageUnavailable) {
          setStorageUnavailable(true)
        }
      }
    },
    [syncPublishedRecoveries],
  )

  const getOrCreateIdempotencyKey = useCallback(
    (intent: BookingPurchaseIntent): string => {
      const activeSessionKey = sessionKeyRef.current
      const activeCustomerEmail = normalizedCustomerEmailRef.current
      if (activeSessionKey.length === 0) {
        return generateIdempotencyKey()
      }

      const normalizedExpectedPrice = normalizePurchaseExpectedPrice(intent.expectedTicketPrice)
      const expectedVenue = intent.expectedVenue ?? ''
      const expectedStartsAt = intent.expectedStartsAt ?? ''
      const normalizedExpectedStartsAt = normalizePurchaseStartsAt(expectedStartsAt)

      const existingMatch = pendingRecordsRef.current.find(
        (record) =>
          record.sessionKey === activeSessionKey &&
          record.eventId === intent.eventId &&
          record.quantity === intent.quantity &&
          record.normalizedExpectedPrice === normalizedExpectedPrice &&
          record.expectedVenue === expectedVenue &&
          record.normalizedExpectedStartsAt === normalizedExpectedStartsAt,
      )

      if (existingMatch !== undefined) {
        return existingMatch.idempotencyKey
      }

      const nextKey = generateIdempotencyKey()
      const newRecord: PendingPurchaseKeyRecord = {
        sessionKey: activeSessionKey,
        customerEmail: activeCustomerEmail,
        idempotencyKey: nextKey,
        eventId: intent.eventId,
        eventName: intent.eventName ?? `Event #${intent.eventId}`,
        eventCategory: intent.eventCategory ?? '',
        eventCode: intent.eventCode ?? '',
        quantity: intent.quantity,
        expectedTicketPrice: normalizedExpectedPrice,
        normalizedExpectedPrice,
        expectedVenue,
        expectedStartsAt,
        normalizedExpectedStartsAt,
        createdAt: new Date().toISOString(),
        outcomeStatus: 'in_flight',
      }

      const nextRecords = [...pendingRecordsRef.current, newRecord]
      pendingRecordsRef.current = nextRecords
      syncPublishedRecoveries(nextRecords)

      if (activeCustomerEmail !== '') {
        const result = upsertCustomerRecoveryRecord(
          activeCustomerEmail,
          toPersistedRecord(newRecord),
        )
        setStorageUnavailable(result.storageUnavailable)
      }

      return nextKey
    },
    [syncPublishedRecoveries],
  )

  const getPendingPurchase = useCallback((eventId: number): PendingPurchaseSummary | null => {
    const activeSessionKey = sessionKeyRef.current
    if (activeSessionKey.length === 0) {
      return null
    }
    for (let index = pendingRecordsRef.current.length - 1; index >= 0; index -= 1) {
      const record = pendingRecordsRef.current[index]
      if (record.sessionKey === activeSessionKey && record.eventId === eventId) {
        return {
          eventId: record.eventId,
          quantity: record.quantity,
          normalizedExpectedPrice: record.normalizedExpectedPrice,
          expectedVenue: record.expectedVenue,
          expectedStartsAt: record.expectedStartsAt,
          normalizedExpectedStartsAt: record.normalizedExpectedStartsAt,
        }
      }
    }
    return null
  }, [])

  return {
    getOrCreateIdempotencyKey,
    getPendingPurchase,
    clearIdempotencyKey,
    markIdempotencyKeyAmbiguous,
    pendingRecoveries,
    storageUnavailable,
  }
}

export { clearCustomerRecoveryStorage }

