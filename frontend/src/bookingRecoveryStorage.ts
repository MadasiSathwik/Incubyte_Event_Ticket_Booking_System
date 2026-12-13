import { parseDecimalPriceToMinorUnits } from './formatting'

export const BOOKING_RECOVERY_STORAGE_KEY = 'event_ticket_booking.pending_recovery.v1'
const MAX_IDEMPOTENCY_KEY_LENGTH = 128

export type BookingRecoveryOutcomeStatus = 'in_flight' | 'ambiguous'

export interface PersistedBookingRecoveryRecord {
  customerEmail: string
  idempotencyKey: string
  eventId: number
  eventName: string
  eventCategory: string
  eventCode: string
  quantity: number
  expectedTicketPrice: string
  expectedVenue: string
  expectedStartsAt: string
  createdAt: string
  outcomeStatus: BookingRecoveryOutcomeStatus
}

export interface RecoveryStorageReadResult {
  records: PersistedBookingRecoveryRecord[]
  storageUnavailable: boolean
}

export interface RecoveryStorageWriteResult {
  records: PersistedBookingRecoveryRecord[]
  storageUnavailable: boolean
}

/**
 * Normalizes customer email identifiers consistently across sessions and reloads.
 */
export function normalizeRecoveryCustomerEmail(email: string): string {
  return email.trim().toLowerCase()
}

function getSessionStorageSafe(): Storage | null {
  try {
    if (typeof window === 'undefined' || !('sessionStorage' in window)) {
      return null
    }
    return window.sessionStorage
  } catch {
    return null
  }
}

function getOwnProperty(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined
}

/**
 * Validates and copies an untrusted stored JSON entry into a fresh plain recovery record,
 * rejecting malformed, corrupted, or non-compliant entries without mutating prototypes.
 */
export function validateStoredRecoveryRecord(
  candidate: unknown,
): PersistedBookingRecoveryRecord | null {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return null
  }

  const raw = candidate as Record<string, unknown>
  const customerEmail = getOwnProperty(raw, 'customerEmail')
  const idempotencyKey = getOwnProperty(raw, 'idempotencyKey')
  const eventId = getOwnProperty(raw, 'eventId')
  const eventName = getOwnProperty(raw, 'eventName')
  const eventCategory = getOwnProperty(raw, 'eventCategory')
  const eventCode = getOwnProperty(raw, 'eventCode')
  const quantity = getOwnProperty(raw, 'quantity')
  const expectedTicketPrice = getOwnProperty(raw, 'expectedTicketPrice')
  const expectedVenue = getOwnProperty(raw, 'expectedVenue')
  const expectedStartsAt = getOwnProperty(raw, 'expectedStartsAt')
  const createdAt = getOwnProperty(raw, 'createdAt')
  const outcomeStatus = getOwnProperty(raw, 'outcomeStatus')

  if (typeof customerEmail !== 'string' || normalizeRecoveryCustomerEmail(customerEmail) === '') {
    return null
  }
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.trim().length === 0 ||
    idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH
  ) {
    return null
  }
  if (typeof eventId !== 'number' || !Number.isSafeInteger(eventId) || eventId <= 0) {
    return null
  }
  if (typeof eventName !== 'string' || eventName.trim().length === 0) {
    return null
  }
  if (typeof eventCategory !== 'string' || typeof eventCode !== 'string') {
    return null
  }
  if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity <= 0) {
    return null
  }
  if (
    typeof expectedTicketPrice !== 'string' ||
    parseDecimalPriceToMinorUnits(expectedTicketPrice) === null
  ) {
    return null
  }
  if (typeof expectedVenue !== 'string' || expectedVenue.length === 0) {
    return null
  }
  if (typeof expectedStartsAt !== 'string' || expectedStartsAt.trim().length === 0) {
    return null
  }
  if (typeof createdAt !== 'string') {
    return null
  }
  if (outcomeStatus !== 'in_flight' && outcomeStatus !== 'ambiguous') {
    return null
  }

  return {
    customerEmail: normalizeRecoveryCustomerEmail(customerEmail),
    idempotencyKey,
    eventId,
    eventName,
    eventCategory,
    eventCode,
    quantity,
    expectedTicketPrice,
    expectedVenue,
    expectedStartsAt,
    createdAt,
    outcomeStatus,
  }
}

function readAllStoredRecordsSafe(): RecoveryStorageReadResult {
  const storage = getSessionStorageSafe()
  if (storage === null) {
    return { records: [], storageUnavailable: true }
  }

  let rawValue: string | null = null
  try {
    rawValue = storage.getItem(BOOKING_RECOVERY_STORAGE_KEY)
  } catch {
    return { records: [], storageUnavailable: true }
  }

  if (rawValue === null || rawValue.trim() === '') {
    return { records: [], storageUnavailable: false }
  }

  let parsed: unknown = null
  try {
    parsed = JSON.parse(rawValue)
  } catch {
    return { records: [], storageUnavailable: false }
  }

  if (!Array.isArray(parsed)) {
    return { records: [], storageUnavailable: false }
  }

  const valid: PersistedBookingRecoveryRecord[] = []
  const seenKeys = new Set<string>()
  for (const item of parsed) {
    const validated = validateStoredRecoveryRecord(item)
    if (validated !== null) {
      const dedupeKey = `${validated.customerEmail}::${validated.idempotencyKey}`
      if (seenKeys.has(dedupeKey)) {
        const existingIndex = valid.findIndex(
          (entry) =>
            entry.customerEmail === validated.customerEmail &&
            entry.idempotencyKey === validated.idempotencyKey,
        )
        if (existingIndex >= 0) {
          valid[existingIndex] = validated
        }
      } else {
        seenKeys.add(dedupeKey)
        valid.push(validated)
      }
    }
  }
  return { records: valid, storageUnavailable: false }
}

function writeAllStoredRecordsSafe(records: PersistedBookingRecoveryRecord[]): boolean {
  const storage = getSessionStorageSafe()
  if (storage === null) {
    return true
  }

  try {
    if (records.length === 0) {
      storage.removeItem(BOOKING_RECOVERY_STORAGE_KEY)
    } else {
      storage.setItem(BOOKING_RECOVERY_STORAGE_KEY, JSON.stringify(records))
    }
    return false
  } catch {
    return true
  }
}

function filterCustomerRecords(
  allRecords: PersistedBookingRecoveryRecord[],
  customerEmail: string,
): PersistedBookingRecoveryRecord[] {
  const normalizedTarget = normalizeRecoveryCustomerEmail(customerEmail)
  if (normalizedTarget === '') {
    return []
  }
  return allRecords.filter(
    (record) => normalizeRecoveryCustomerEmail(record.customerEmail) === normalizedTarget,
  )
}

/**
 * Loads validated pending booking recovery records for the currently verified customer,
 * promoting pre-refresh in-flight requests to ambiguous recoverable state.
 */
export function loadCustomerRecoveryRecords(customerEmail: string): RecoveryStorageReadResult {
  const normalizedTarget = normalizeRecoveryCustomerEmail(customerEmail)
  if (normalizedTarget === '') {
    return { records: [], storageUnavailable: false }
  }

  const { records: allRecords, storageUnavailable } = readAllStoredRecordsSafe()
  const customerRecords = filterCustomerRecords(allRecords, normalizedTarget).map((record) => ({
    ...record,
    outcomeStatus: 'ambiguous' as const,
  }))

  return { records: customerRecords, storageUnavailable }
}

interface CustomerStoragePartition {
  normalizedTarget: string
  otherAccounts: PersistedBookingRecoveryRecord[]
  sameAccount: PersistedBookingRecoveryRecord[]
  readUnavailable: boolean
}

function partitionCustomerRecords(customerEmail: string): CustomerStoragePartition | null {
  const normalizedTarget = normalizeRecoveryCustomerEmail(customerEmail)
  if (normalizedTarget === '') {
    return null
  }

  const { records: existingAll, storageUnavailable: readUnavailable } = readAllStoredRecordsSafe()
  const otherAccounts: PersistedBookingRecoveryRecord[] = []
  const sameAccount: PersistedBookingRecoveryRecord[] = []

  for (const record of existingAll) {
    if (normalizeRecoveryCustomerEmail(record.customerEmail) === normalizedTarget) {
      sameAccount.push(record)
    } else {
      otherAccounts.push(record)
    }
  }

  return { normalizedTarget, otherAccounts, sameAccount, readUnavailable }
}

function commitCustomerRecords(
  otherAccounts: PersistedBookingRecoveryRecord[],
  updatedCustomer: PersistedBookingRecoveryRecord[],
  readUnavailable: boolean,
): RecoveryStorageWriteResult {
  const writeUnavailable = writeAllStoredRecordsSafe([...otherAccounts, ...updatedCustomer])
  return {
    records: updatedCustomer,
    storageUnavailable: readUnavailable || writeUnavailable,
  }
}

/**
 * Persists a booking attempt for the customer without overwriting distinct unresolved intents.
 */
export function upsertCustomerRecoveryRecord(
  customerEmail: string,
  nextRecord: PersistedBookingRecoveryRecord,
): RecoveryStorageWriteResult {
  const partition = partitionCustomerRecords(customerEmail)
  if (partition === null) {
    return { records: [], storageUnavailable: false }
  }

  const normalizedRecord: PersistedBookingRecoveryRecord = {
    ...nextRecord,
    customerEmail: partition.normalizedTarget,
  }

  const existingIndex = partition.sameAccount.findIndex(
    (item) => item.idempotencyKey === normalizedRecord.idempotencyKey,
  )
  const updatedCustomer =
    existingIndex >= 0
      ? partition.sameAccount.map((item, idx) => (idx === existingIndex ? normalizedRecord : item))
      : [...partition.sameAccount, normalizedRecord]

  return commitCustomerRecords(partition.otherAccounts, updatedCustomer, partition.readUnavailable)
}

/**
 * Removes a single resolved or rejected booking intent by Idempotency-Key for this customer.
 */
export function removeCustomerRecoveryRecord(
  customerEmail: string,
  idempotencyKey: string,
): RecoveryStorageWriteResult {
  const partition = partitionCustomerRecords(customerEmail)
  if (partition === null) {
    return { records: [], storageUnavailable: false }
  }

  const remainingCustomer = partition.sameAccount.filter(
    (item) => item.idempotencyKey !== idempotencyKey,
  )
  return commitCustomerRecords(partition.otherAccounts, remainingCustomer, partition.readUnavailable)
}

/**
 * Clears all persisted recovery entries belonging only to the signing-out customer.
 */
export function clearCustomerRecoveryStorage(customerEmail: string): RecoveryStorageWriteResult {
  const partition = partitionCustomerRecords(customerEmail)
  if (partition === null) {
    return { records: [], storageUnavailable: false }
  }

  return commitCustomerRecords(partition.otherAccounts, [], partition.readUnavailable)
}
