import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import BookingDrawer, { parseTicketQuantity } from './BookingDrawer'
import BookingRecoveryBanner from './BookingRecoveryBanner'
import EventDiscoveryCard from './EventDiscoveryCard'
import EventSearchControls, { type EventSearchFilters } from './EventSearchControls'
import FeaturedEventHero from './FeaturedEventHero'
import PriceChangeDialog from './PriceChangeDialog'
import {
  type BookingIdempotencyController,
  IDEMPOTENCY_KEY_HEADER,
  isAmbiguousBookingOutcomeStatus,
  isIdempotencyKeyConflictDetail,
  isValidBookingId,
  normalizePurchaseExpectedPrice,
  normalizePurchaseStartsAt,
  useBookingIdempotencyKey,
} from './bookingIdempotency'
import { type PersistedBookingRecoveryRecord } from './bookingRecoveryStorage'
import {
  getCustomerEventAvailability,
  isReleaseNotOpenConflictDetail,
} from './eventAvailability'
import { calculateBookingTotalDecimal, formatDecimalPrice } from './formatting'
import { useCustomerReleaseSync } from './useCustomerReleaseSync'

export type EventReleaseStatus = 'scheduled' | 'released'

export interface UpcomingEvent {
  id: number
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string | number
  seats_available: number
  booking_opens_at?: string | null
  release_status?: EventReleaseStatus
}

interface UpcomingEventsDashboardProps {
  accessToken: string
  bookingIdempotency?: BookingIdempotencyController
  onUnauthorized: () => void
  onOpenMyBookings?: () => void
}

type EventsLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; events: UpcomingEvent[] }
  | { status: 'error'; message: string }

interface EventsRequest {
  filters: EventSearchFilters
  attempt: number
  silent: boolean
}

interface BookingConfirmation {
  bookingId: number
  eventName: string
  tickets: number
}

interface BookingApiResponse {
  id?: unknown
  detail?: unknown
}

type BookingConflictKind = 'price' | 'details'

interface BookingChangePrompt {
  event: UpcomingEvent
  quantity: number
  previousPrice: string
  updatedPrice: string
  revisedTotal: string
  previousVenue: string
  previousStartsAt: string
}

type EventsFetchResult =
  | { status: 'loaded'; events: UpcomingEvent[] }
  | { status: 'unauthorized' }
  | { status: 'error'; message: string }

const EMPTY_FILTERS: EventSearchFilters = {
  name: '',
  venue: '',
  category: '',
  date_from: '',
  date_to: '',
  min_price: '',
  max_price: '',
}

function normalizeFilters(filters: EventSearchFilters): EventSearchFilters {
  return {
    name: filters.name.trim(),
    venue: filters.venue.trim(),
    category: filters.category.trim(),
    date_from: filters.date_from.trim(),
    date_to: filters.date_to.trim(),
    min_price: filters.min_price.trim(),
    max_price: filters.max_price.trim(),
  }
}

function hasActiveFilters(filters: EventSearchFilters): boolean {
  return Object.values(filters).some((value) => value.length > 0)
}

function validateFilterRanges(filters: EventSearchFilters): string | null {
  if (filters.date_from !== '' && filters.date_to !== '' && filters.date_from > filters.date_to) {
    return 'From date must be on or before To date.'
  }

  const minPrice = filters.min_price !== '' ? Number(filters.min_price) : null
  const maxPrice = filters.max_price !== '' ? Number(filters.max_price) : null

  if (minPrice !== null && (!Number.isFinite(minPrice) || minPrice < 0)) {
    return 'Minimum price must be zero or greater.'
  }

  if (maxPrice !== null && (!Number.isFinite(maxPrice) || maxPrice < 0)) {
    return 'Maximum price must be zero or greater.'
  }

  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return 'Minimum price must be less than or equal to Maximum price.'
  }

  return null
}

function buildEventsUrl(filters: EventSearchFilters): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(filters) as Array<[keyof EventSearchFilters, string]>) {
    if (value !== '') {
      params.set(key, value)
    }
  }

  const hasFilterParams = Array.from(params.keys()).length > 0
  params.set('include_release', 'true')

  const pathname = hasFilterParams ? '/api/events/search' : '/api/events'
  return `${pathname}?${params.toString()}`
}

export function formatAvailableSeats(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} available`
}

export function isUpcomingEvent(value: unknown): value is UpcomingEvent {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  const hasValidBookingOpensAt =
    candidate.booking_opens_at === undefined ||
    candidate.booking_opens_at === null ||
    typeof candidate.booking_opens_at === 'string'
  const hasValidReleaseStatus =
    candidate.release_status === undefined ||
    candidate.release_status === 'scheduled' ||
    candidate.release_status === 'released'

  return (
    typeof candidate.id === 'number' &&
    typeof candidate.event_code === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.venue === 'string' &&
    typeof candidate.category === 'string' &&
    typeof candidate.starts_at === 'string' &&
    (typeof candidate.ticket_price === 'string' || typeof candidate.ticket_price === 'number') &&
    typeof candidate.seats_available === 'number' &&
    hasValidBookingOpensAt &&
    hasValidReleaseStatus
  )
}

async function fetchEventsFromApi(
  url: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<EventsFetchResult> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      signal,
    })

    if (response.status === 401) {
      return { status: 'unauthorized' }
    }

    if (!response.ok) {
      return {
        status: 'error',
        message: 'Unable to load upcoming events. Please try again.',
      }
    }

    let payload: unknown = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (!Array.isArray(payload) || !payload.every(isUpcomingEvent)) {
      return {
        status: 'error',
        message: 'Received an unexpected event list response. Please try again.',
      }
    }

    return { status: 'loaded', events: payload }
  } catch {
    return {
      status: 'error',
      message: 'Unable to reach the events service. Check your connection and try again.',
    }
  }
}

export default function UpcomingEventsDashboard({
  accessToken,
  bookingIdempotency: externalBookingIdempotency,
  onUnauthorized,
  onOpenMyBookings,
}: UpcomingEventsDashboardProps) {
  const [filterInputs, setFilterInputs] = useState<EventSearchFilters>(EMPTY_FILTERS)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [activeRequest, setActiveRequest] = useState<EventsRequest>({
    filters: EMPTY_FILTERS,
    attempt: 0,
    silent: false,
  })
  const [state, setState] = useState<EventsLoadState>({ status: 'loading' })
  const [featuredEventIndex, setFeaturedEventIndex] = useState(0)
  const [drawerEventSnapshot, setDrawerEventSnapshot] = useState<UpcomingEvent | null>(null)
  const [ticketQuantities, setTicketQuantities] = useState<Record<number, string>>({})
  const [bookingErrors, setBookingErrors] = useState<Record<number, string>>({})
  const [dashboardBookingAlert, setDashboardBookingAlert] = useState<string | null>(null)
  const [pendingBookingEventId, setPendingBookingEventId] = useState<number | null>(null)
  const [bookingConfirmation, setBookingConfirmation] = useState<BookingConfirmation | null>(null)
  const [priceChangePrompt, setPriceChangePrompt] = useState<BookingChangePrompt | null>(null)
  const [priceDialogError, setPriceDialogError] = useState<string | null>(null)
  const [isConfirmingPriceChange, setIsConfirmingPriceChange] = useState(false)
  const [retryingRecoveryKey, setRetryingRecoveryKey] = useState<string | null>(null)
  const [recoveryErrors, setRecoveryErrors] = useState<Record<string, string>>({})
  const [fetchSettledCount, setFetchSettledCount] = useState(0)
  const [userActionGeneration, setUserActionGeneration] = useState(0)

  const latestRequestIdRef = useRef(0)
  const isEventsFetchInFlightRef = useRef(false)
  const bookingInFlightRef = useRef(false)
  const bookingSessionEpochRef = useRef(0)
  const isMountedRef = useRef(true)
  const bookTriggerRef = useRef<HTMLElement | null>(null)
  const localBookingIdempotency = useBookingIdempotencyKey(
    externalBookingIdempotency === undefined ? accessToken : '',
  )
  const activeIdempotencyController = externalBookingIdempotency ?? localBookingIdempotency
  const {
    getOrCreateIdempotencyKey,
    getPendingPurchase,
    clearIdempotencyKey,
    markIdempotencyKeyAmbiguous,
    pendingRecoveries = [],
    storageUnavailable = false,
  } = activeIdempotencyController

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    bookingSessionEpochRef.current += 1
    bookingInFlightRef.current = false
    setDrawerEventSnapshot(null)
    setPriceChangePrompt(null)
    setPriceDialogError(null)
    setPendingBookingEventId(null)
    setIsConfirmingPriceChange(false)
    setRetryingRecoveryKey(null)
    setRecoveryErrors({})
    setBookingConfirmation(null)
    setUserActionGeneration((prev) => prev + 1)
    bookTriggerRef.current = null
  }, [accessToken])

  useEffect(() => {
    const controller = new AbortController()
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    isEventsFetchInFlightRef.current = true
    let active = true

    const isCurrentRequest = () =>
      active && !controller.signal.aborted && latestRequestIdRef.current === requestId

    async function fetchUpcomingEvents() {
      if (!activeRequest.silent) {
        setState({ status: 'loading' })
      }

      try {
        const result = await fetchEventsFromApi(
          buildEventsUrl(activeRequest.filters),
          accessToken,
          controller.signal,
        )

        if (!isCurrentRequest()) {
          return
        }

        if (result.status === 'unauthorized') {
          onUnauthorized()
          return
        }

        if (result.status === 'error') {
          setState((prevState) =>
            activeRequest.silent && prevState.status === 'loaded'
              ? prevState
              : { status: 'error', message: result.message },
          )
          return
        }

        setState({ status: 'loaded', events: result.events })
      } finally {
        if (latestRequestIdRef.current === requestId) {
          isEventsFetchInFlightRef.current = false
        }
        if (isCurrentRequest()) {
          setFetchSettledCount((prev) => prev + 1)
        }
      }
    }

    void fetchUpcomingEvents()

    return () => {
      active = false
      controller.abort()
      if (latestRequestIdRef.current === requestId) {
        isEventsFetchInFlightRef.current = false
      }
    }
  }, [accessToken, activeRequest, onUnauthorized])

  const requestReleaseAvailabilityRefresh = useCallback(() => {
    if (isEventsFetchInFlightRef.current || !isMountedRef.current) {
      return
    }
    isEventsFetchInFlightRef.current = true
    setActiveRequest((prev) => ({
      filters: prev.filters,
      attempt: prev.attempt + 1,
      silent: true,
    }))
  }, [])

  const loadedEvents = state.status === 'loaded' ? state.events : []
  const { nowMs, syncClockNow } = useCustomerReleaseSync({
    events: loadedEvents,
    isActive: state.status === 'loaded',
    isFetchInFlightRef: isEventsFetchInFlightRef,
    fetchSettledCount,
    userActionGeneration,
    onRefreshAvailability: requestReleaseAvailabilityRefresh,
  })

  function updateFilterField(key: keyof EventSearchFilters, value: string) {
    setFilterInputs((prev) => ({
      ...prev,
      [key]: value,
    }))
    if (validationError !== null) {
      setValidationError(null)
    }
  }

  function applySearchFilters(nextFilters: EventSearchFilters) {
    const normalized = normalizeFilters(nextFilters)
    const rangeError = validateFilterRanges(normalized)
    if (rangeError !== null) {
      setValidationError(rangeError)
      return
    }

    setValidationError(null)
    setDashboardBookingAlert(null)
    setFeaturedEventIndex(0)
    setDrawerEventSnapshot(null)
    setUserActionGeneration((prev) => prev + 1)
    setActiveRequest((prev) => ({
      filters: normalized,
      attempt: prev.attempt + 1,
      silent: false,
    }))
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    applySearchFilters(filterInputs)
  }

  function handleSelectCategory(category: string) {
    const nextFilters = {
      ...filterInputs,
      category,
    }
    setFilterInputs(nextFilters)
    applySearchFilters(nextFilters)
  }

  function handleRemoveFilter(key: keyof EventSearchFilters) {
    const nextFilters = {
      ...filterInputs,
      [key]: '',
    }
    setFilterInputs(nextFilters)
    applySearchFilters(nextFilters)
  }

  function handleClearFilters() {
    setFilterInputs(EMPTY_FILTERS)
    applySearchFilters(EMPTY_FILTERS)
  }

  function handleRetry() {
    setDashboardBookingAlert(null)
    setUserActionGeneration((prev) => prev + 1)
    setActiveRequest((prev) => ({
      filters: prev.filters,
      attempt: prev.attempt + 1,
      silent: false,
    }))
  }

  function refreshAvailabilityInBackground() {
    setActiveRequest((prev) => ({
      filters: prev.filters,
      attempt: prev.attempt + 1,
      silent: true,
    }))
  }

  function handleTicketQuantityChange(eventId: number, value: string) {
    setTicketQuantities((prev) => ({
      ...prev,
      [eventId]: value,
    }))
    setDashboardBookingAlert(null)
    setBookingErrors((prev) => {
      if (!(eventId in prev)) {
        return prev
      }
      const next = { ...prev }
      delete next[eventId]
      return next
    })
  }

  function setCardBookingError(eventId: number, message: string) {
    setBookingErrors((prev) => ({
      ...prev,
      [eventId]: message,
    }))
  }

  function clearCardBookingError(eventId: number) {
    setBookingErrors((prev) => {
      if (!(eventId in prev)) {
        return prev
      }
      const next = { ...prev }
      delete next[eventId]
      return next
    })
  }

  function clearRecoveryError(key: string) {
    setRecoveryErrors((prev) => {
      if (!(key in prev)) {
        return prev
      }
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  function reportBookingFailure(
    eventId: number,
    message: string,
    isVisibleInList: boolean,
    forceDashboardAlert = false,
  ) {
    if (isVisibleInList && !forceDashboardAlert) {
      setDashboardBookingAlert(null)
      setCardBookingError(eventId, message)
      return
    }

    clearCardBookingError(eventId)
    setDashboardBookingAlert(message)
  }

  async function refreshFilteredListSnapshot(
    filtersSnapshot: EventSearchFilters,
  ): Promise<EventsFetchResult> {
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId

    const result = await fetchEventsFromApi(buildEventsUrl(filtersSnapshot), accessToken)
    if (!isMountedRef.current) {
      return result
    }

    if (result.status === 'unauthorized') {
      return result
    }

    if (result.status === 'loaded' && latestRequestIdRef.current === requestId) {
      setState({ status: 'loaded', events: result.events })
    }

    return result
  }

  async function retrieveLatestEventForConflict(
    targetEventId: number,
    filtersSnapshot: EventSearchFilters,
    conflictKind: BookingConflictKind,
  ): Promise<
    | { outcome: 'unauthorized' }
    | { outcome: 'error'; message: string }
    | { outcome: 'resolved'; event: UpcomingEvent | null; isVisibleInList: boolean }
  > {
    const refreshFailedMessage =
      conflictKind === 'details'
        ? 'Event details changed, and the latest event details could not be loaded. Refresh and try again.'
        : 'Ticket price changed, and the latest event details could not be loaded. Refresh and try again.'

    const filteredResult = await refreshFilteredListSnapshot(filtersSnapshot)
    if (!isMountedRef.current) {
      return { outcome: 'error', message: refreshFailedMessage }
    }

    if (filteredResult.status === 'unauthorized') {
      return { outcome: 'unauthorized' }
    }

    if (filteredResult.status === 'error') {
      return { outcome: 'error', message: refreshFailedMessage }
    }

    const visibleEvent = filteredResult.events.find((item) => item.id === targetEventId) ?? null
    if (visibleEvent !== null) {
      return { outcome: 'resolved', event: visibleEvent, isVisibleInList: true }
    }

    if (!hasActiveFilters(filtersSnapshot)) {
      return { outcome: 'resolved', event: null, isVisibleInList: false }
    }

    // Preserve active search filters while checking unfiltered /api/events in case the
    // updated venue, date, or price moved the event outside the customer's active filter thresholds.
    const unfilteredResult = await fetchEventsFromApi('/api/events?include_release=true', accessToken)
    if (!isMountedRef.current) {
      return { outcome: 'error', message: refreshFailedMessage }
    }

    if (unfilteredResult.status === 'unauthorized') {
      return { outcome: 'unauthorized' }
    }

    if (unfilteredResult.status === 'error') {
      return { outcome: 'error', message: refreshFailedMessage }
    }

    const fallbackEvent = unfilteredResult.events.find((item) => item.id === targetEventId) ?? null
    return { outcome: 'resolved', event: fallbackEvent, isVisibleInList: false }
  }

  async function handleEventChangeConflict(options: {
    conflictKind: BookingConflictKind
    targetEvent: UpcomingEvent
    quantity: number
    previousPrice: string
    previousVenue: string
    previousStartsAt: string
    fromPriceDialog: boolean
    filtersSnapshot: EventSearchFilters
    sessionEpoch: number
    idempotencyKey: string
  }) {
    const resolution = await retrieveLatestEventForConflict(
      options.targetEvent.id,
      options.filtersSnapshot,
      options.conflictKind,
    )
    if (!isMountedRef.current || bookingSessionEpochRef.current !== options.sessionEpoch) {
      return
    }

    if (resolution.outcome === 'unauthorized') {
      clearIdempotencyKey(options.idempotencyKey)
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      bookTriggerRef.current = null
      onUnauthorized()
      return
    }

    if (resolution.outcome === 'error') {
      const visibleInCurrentList =
        state.status === 'loaded' &&
        state.events.some((item) => item.id === options.targetEvent.id)
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(options.targetEvent.id, resolution.message, visibleInCurrentList)
      return
    }

    const latestEvent = resolution.event
    if (latestEvent === null) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      bookTriggerRef.current = null
      reportBookingFailure(
        options.targetEvent.id,
        `${options.targetEvent.name} is no longer available for booking.`,
        false,
      )
      return
    }

    const latestAvailability = getCustomerEventAvailability(latestEvent)
    if (latestAvailability.isScheduled) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(
        latestEvent.id,
        'Ticket sales have not opened yet.',
        resolution.isVisibleInList,
      )
      return
    }

    if (latestAvailability.isStarted) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(
        latestEvent.id,
        `${latestEvent.name} has already started.`,
        resolution.isVisibleInList,
      )
      return
    }

    if (latestAvailability.isSoldOut) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(
        latestEvent.id,
        `${latestEvent.name} is sold out.`,
        resolution.isVisibleInList,
      )
      return
    }

    if (options.quantity > latestEvent.seats_available) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      const seatWord = latestEvent.seats_available === 1 ? 'seat remains' : 'seats remain'
      reportBookingFailure(
        latestEvent.id,
        `Only ${latestEvent.seats_available} ${seatWord} for ${latestEvent.name}.`,
        resolution.isVisibleInList,
      )
      return
    }

    const updatedPrice = formatDecimalPrice(latestEvent.ticket_price)
    const revisedTotal = calculateBookingTotalDecimal(updatedPrice, options.quantity)
    if (revisedTotal === null) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(
        latestEvent.id,
        'Unable to calculate the updated booking total. Please try again.',
        resolution.isVisibleInList,
      )
      return
    }

    const venueChanged = options.previousVenue !== latestEvent.venue
    const scheduleChanged =
      normalizePurchaseStartsAt(options.previousStartsAt) !==
      normalizePurchaseStartsAt(latestEvent.starts_at)
    const priceChanged =
      normalizePurchaseExpectedPrice(options.previousPrice) !==
      normalizePurchaseExpectedPrice(updatedPrice)

    if (!venueChanged && !scheduleChanged && !priceChanged) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(
        latestEvent.id,
        'Event details changed before your booking completed. Review the updated details and try booking again.',
        resolution.isVisibleInList,
      )
      return
    }

    clearCardBookingError(latestEvent.id)
    setDashboardBookingAlert(null)
    setPriceDialogError(
      options.fromPriceDialog
        ? venueChanged || scheduleChanged
          ? 'Event details changed again before confirmation. Review the updated details below before confirming.'
          : 'The ticket price changed again before confirmation. Review the updated price below before confirming.'
        : null,
    )
    setPriceChangePrompt({
      event: latestEvent,
      quantity: options.quantity,
      previousPrice: options.previousPrice,
      updatedPrice,
      revisedTotal,
      previousVenue: options.previousVenue,
      previousStartsAt: options.previousStartsAt,
    })
  }

  function expireBookingSession(idempotencyKey: string, preserveAmbiguousRecovery: boolean) {
    if (idempotencyKey !== '') {
      clearIdempotencyKey(
        idempotencyKey,
        preserveAmbiguousRecovery ? { onlyIfInFlight: true } : undefined,
      )
    }
    setDrawerEventSnapshot(null)
    setPriceChangePrompt(null)
    setPriceDialogError(null)
    bookTriggerRef.current = null
    onUnauthorized()
  }

  function routeBookingError(options: {
    isFromRecoveryBanner: boolean
    fromPriceDialog: boolean
    eventId: number
    idempotencyKey: string
    message: string
    showInRecoveryBanner?: boolean
  }) {
    if (
      options.isFromRecoveryBanner &&
      options.showInRecoveryBanner !== false &&
      options.idempotencyKey !== ''
    ) {
      setRecoveryErrors((prev) => ({ ...prev, [options.idempotencyKey]: options.message }))
    } else if (options.isFromRecoveryBanner) {
      setDashboardBookingAlert(options.message)
    } else if (options.fromPriceDialog) {
      setPriceDialogError(options.message)
    } else {
      setCardBookingError(options.eventId, options.message)
    }
  }

  async function submitBookingRequest(options: {
    targetEvent: UpcomingEvent
    quantity: number
    expectedPrice: string
    expectedVenue: string
    expectedStartsAt: string
    fromPriceDialog: boolean
    explicitRecoveryKey?: string
  }) {
    if (bookingInFlightRef.current) {
      return
    }

    const isFromRecoveryBanner = options.explicitRecoveryKey !== undefined
    const sessionEpoch = bookingSessionEpochRef.current
    const isCurrentBookingSession = () =>
      isMountedRef.current && bookingSessionEpochRef.current === sessionEpoch

    const filtersSnapshot = activeRequest.filters
    bookingInFlightRef.current = true
    if (isFromRecoveryBanner) {
      setRetryingRecoveryKey(options.explicitRecoveryKey ?? null)
      if (options.explicitRecoveryKey !== undefined) {
        clearRecoveryError(options.explicitRecoveryKey)
      }
      setDashboardBookingAlert(null)
    } else if (options.fromPriceDialog) {
      setIsConfirmingPriceChange(true)
      setPriceDialogError(null)
    } else {
      setPendingBookingEventId(options.targetEvent.id)
      clearCardBookingError(options.targetEvent.id)
      setDashboardBookingAlert(null)
    }

    let idempotencyKey = options.explicitRecoveryKey ?? ''
    try {
      if (idempotencyKey === '') {
        idempotencyKey = getOrCreateIdempotencyKey({
          eventId: options.targetEvent.id,
          quantity: options.quantity,
          expectedTicketPrice: options.expectedPrice,
          expectedVenue: options.expectedVenue,
          expectedStartsAt: options.expectedStartsAt,
          eventName: options.targetEvent.name,
          eventCategory: options.targetEvent.category,
          eventCode: options.targetEvent.event_code,
        })
      }

      const response = await fetch(`/api/events/${options.targetEvent.id}/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
          [IDEMPOTENCY_KEY_HEADER]: idempotencyKey,
        },
        body: JSON.stringify({
          tickets: options.quantity,
          expected_ticket_price: options.expectedPrice,
          expected_venue: options.expectedVenue,
          expected_starts_at: options.expectedStartsAt,
        }),
      })

      if (!isCurrentBookingSession()) {
        return
      }

      if (response.status === 401) {
        expireBookingSession(idempotencyKey, true)
        return
      }

      let payload: BookingApiResponse | null = null
      try {
        payload = (await response.json()) as BookingApiResponse
      } catch {
        payload = null
      }

      if (!isCurrentBookingSession()) {
        return
      }

      if (response.status === 409) {
        clearIdempotencyKey(idempotencyKey)
        clearRecoveryError(idempotencyKey)
        const conflictDetail =
          typeof payload?.detail === 'string' && payload.detail.trim().length > 0
            ? payload.detail.trim()
            : 'Unable to complete booking due to a seat or schedule conflict.'

        const isPriceConflict = /^ticket price has changed$/i.test(conflictDetail)
        const isDetailsConflict = /^event details have changed$/i.test(conflictDetail)
        if (isPriceConflict || isDetailsConflict) {
          setDrawerEventSnapshot(null)
          await handleEventChangeConflict({
            conflictKind: isPriceConflict ? 'price' : 'details',
            targetEvent: options.targetEvent,
            quantity: options.quantity,
            previousPrice: options.expectedPrice,
            previousVenue: options.expectedVenue,
            previousStartsAt: options.expectedStartsAt,
            fromPriceDialog: options.fromPriceDialog,
            filtersSnapshot,
            sessionEpoch,
            idempotencyKey,
          })
          return
        }

        const isKeyConflict = isIdempotencyKeyConflictDetail(conflictDetail)
        const isReleaseNotOpen = isReleaseNotOpenConflictDetail(conflictDetail)
        const refreshResult = await refreshFilteredListSnapshot(filtersSnapshot)
        if (!isCurrentBookingSession()) {
          return
        }
        if (refreshResult.status === 'unauthorized') {
          expireBookingSession(idempotencyKey, false)
          return
        }

        const refreshedMatch =
          refreshResult.status === 'loaded'
            ? (refreshResult.events.find((item) => item.id === options.targetEvent.id) ?? null)
            : null
        const isVisibleInList =
          refreshResult.status === 'loaded'
            ? refreshedMatch !== null
            : state.status === 'loaded' &&
              state.events.some((item) => item.id === options.targetEvent.id)
        const refreshedAvailability =
          refreshedMatch !== null ? getCustomerEventAvailability(refreshedMatch) : null

        setPriceChangePrompt(null)
        setPriceDialogError(null)
        if (
          !isReleaseNotOpen &&
          !options.fromPriceDialog &&
          !isFromRecoveryBanner &&
          refreshedMatch !== null &&
          refreshedAvailability?.canBook === true
        ) {
          setDrawerEventSnapshot(refreshedMatch)
        } else {
          setDrawerEventSnapshot(null)
          bookTriggerRef.current = null
        }
        const failureMessage = isKeyConflict
          ? `${conflictDetail}. Check My Bookings before submitting a new request.`
          : conflictDetail
        reportBookingFailure(
          options.targetEvent.id,
          failureMessage,
          isVisibleInList,
          isFromRecoveryBanner,
        )
        return
      }

      if (response.status === 404) {
        clearIdempotencyKey(idempotencyKey)
        clearRecoveryError(idempotencyKey)
        const notFoundDetail =
          typeof payload?.detail === 'string' && payload.detail.trim().length > 0
            ? payload.detail.trim()
            : `${options.targetEvent.name} is no longer available for booking.`

        const refreshResult = await refreshFilteredListSnapshot(filtersSnapshot)
        if (!isCurrentBookingSession()) {
          return
        }
        if (refreshResult.status === 'unauthorized') {
          expireBookingSession(idempotencyKey, false)
          return
        }

        const isVisibleInList =
          refreshResult.status === 'loaded' &&
          refreshResult.events.some((item) => item.id === options.targetEvent.id)

        setDrawerEventSnapshot(null)
        setPriceChangePrompt(null)
        setPriceDialogError(null)
        reportBookingFailure(
          options.targetEvent.id,
          notFoundDetail,
          isVisibleInList,
          isFromRecoveryBanner,
        )
        return
      }

      if (response.status !== 201) {
        const isAmbiguous = isAmbiguousBookingOutcomeStatus(response.status) || response.status >= 500
        if (isAmbiguous) {
          markIdempotencyKeyAmbiguous?.(idempotencyKey)
        } else {
          clearIdempotencyKey(idempotencyKey)
          clearRecoveryError(idempotencyKey)
        }
        routeBookingError({
          isFromRecoveryBanner,
          fromPriceDialog: options.fromPriceDialog,
          eventId: options.targetEvent.id,
          idempotencyKey,
          message: 'Unable to complete booking. Please try again.',
          showInRecoveryBanner: isAmbiguous,
        })
        return
      }

      if (!isValidBookingId(payload?.id)) {
        markIdempotencyKeyAmbiguous?.(idempotencyKey)
        routeBookingError({
          isFromRecoveryBanner,
          fromPriceDialog: options.fromPriceDialog,
          eventId: options.targetEvent.id,
          idempotencyKey,
          message: 'Unexpected response from booking service. Please try again.',
        })
        return
      }

      clearIdempotencyKey(idempotencyKey)
      clearRecoveryError(idempotencyKey)
      setDrawerEventSnapshot(null)
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      setDashboardBookingAlert(null)
      bookTriggerRef.current = null
      setBookingConfirmation({
        bookingId: payload.id,
        eventName: options.targetEvent.name,
        tickets: options.quantity,
      })
      setTicketQuantities((prev) => ({
        ...prev,
        [options.targetEvent.id]: '1',
      }))
      refreshAvailabilityInBackground()
    } catch {
      if (!isCurrentBookingSession()) {
        return
      }
      if (idempotencyKey !== '') {
        markIdempotencyKeyAmbiguous?.(idempotencyKey)
      }
      routeBookingError({
        isFromRecoveryBanner,
        fromPriceDialog: options.fromPriceDialog,
        eventId: options.targetEvent.id,
        idempotencyKey,
        message: 'Unable to reach the booking service. Check your connection and try again.',
      })
    } finally {
      if (bookingSessionEpochRef.current === sessionEpoch) {
        bookingInFlightRef.current = false
        if (isMountedRef.current) {
          if (isFromRecoveryBanner) {
            setRetryingRecoveryKey(null)
          } else if (options.fromPriceDialog) {
            setIsConfirmingPriceChange(false)
          } else {
            setPendingBookingEventId(null)
          }
        }
      }
    }
  }

  async function handleRetryPendingRecovery(record: PersistedBookingRecoveryRecord) {
    if (bookingInFlightRef.current) {
      return
    }

    await submitBookingRequest({
      targetEvent: {
        id: record.eventId,
        event_code: record.eventCode,
        name: record.eventName,
        venue: record.expectedVenue,
        category: record.eventCategory,
        starts_at: record.expectedStartsAt,
        ticket_price: record.expectedTicketPrice,
        seats_available: record.quantity,
      },
      quantity: record.quantity,
      expectedPrice: record.expectedTicketPrice,
      expectedVenue: record.expectedVenue,
      expectedStartsAt: record.expectedStartsAt,
      fromPriceDialog: false,
      explicitRecoveryKey: record.idempotencyKey,
    })
  }

  function handleOpenBookingDrawer(event: UpcomingEvent, triggerElement: HTMLElement | null) {
    const liveNowMs = syncClockNow()
    const availability = getCustomerEventAvailability(event, liveNowMs)
    if (bookingInFlightRef.current || !availability.canBook) {
      return
    }
    bookTriggerRef.current = triggerElement
    clearCardBookingError(event.id)
    setDashboardBookingAlert(null)

    const hasDraftQuantity = Object.prototype.hasOwnProperty.call(ticketQuantities, event.id)
    if (!hasDraftQuantity) {
      const pendingPurchase = getPendingPurchase(event.id)
      if (pendingPurchase !== null) {
        setTicketQuantities((prev) => ({
          ...prev,
          [event.id]: String(pendingPurchase.quantity),
        }))
        if (pendingPurchase.quantity > event.seats_available) {
          const seatWord = event.seats_available === 1 ? 'seat remains' : 'seats remain'
          setCardBookingError(
            event.id,
            `Only ${event.seats_available} ${seatWord} for your previous ${pendingPurchase.quantity}-ticket request. Adjust the quantity before booking.`,
          )
        }
      }
    }

    setDrawerEventSnapshot(event)
  }

  function handleCloseBookingDrawer() {
    if (bookingInFlightRef.current) {
      return
    }
    setDrawerEventSnapshot(null)
    const trigger = bookTriggerRef.current
    bookTriggerRef.current = null
    queueMicrotask(() => {
      if (trigger !== null && trigger.isConnected) {
        trigger.focus()
      }
    })
  }

  async function handleBookSubmit(event: UpcomingEvent) {
    if (bookingInFlightRef.current) {
      return
    }

    const liveNowMs = syncClockNow()
    const availability = getCustomerEventAvailability(event, liveNowMs)
    if (!availability.canBook) {
      if (availability.isStarted) {
        setCardBookingError(event.id, 'Booking Closed — this event has already started.')
      } else if (availability.isScheduled) {
        setCardBookingError(event.id, 'Ticket sales have not opened yet.')
      } else {
        setCardBookingError(event.id, 'Sold out — no seats remaining.')
      }
      return
    }

    const rawQuantity = ticketQuantities[event.id] ?? '1'
    const quantity = parseTicketQuantity(rawQuantity, event.seats_available)
    if (quantity === null) {
      setCardBookingError(
        event.id,
        `Enter a whole number of tickets from 1 to ${event.seats_available}.`,
      )
      return
    }

    await submitBookingRequest({
      targetEvent: event,
      quantity,
      expectedPrice: formatDecimalPrice(event.ticket_price),
      expectedVenue: event.venue,
      expectedStartsAt: event.starts_at,
      fromPriceDialog: false,
    })
  }

  function handleCancelPriceChange() {
    if (bookingInFlightRef.current) {
      return
    }
    setPriceChangePrompt(null)
    setPriceDialogError(null)
    const trigger = bookTriggerRef.current
    bookTriggerRef.current = null
    queueMicrotask(() => {
      if (trigger !== null && trigger.isConnected) {
        trigger.focus()
      }
    })
  }

  async function handleConfirmPriceChange() {
    if (priceChangePrompt === null || bookingInFlightRef.current) {
      return
    }

    await submitBookingRequest({
      targetEvent: priceChangePrompt.event,
      quantity: priceChangePrompt.quantity,
      expectedPrice: priceChangePrompt.updatedPrice,
      expectedVenue: priceChangePrompt.event.venue,
      expectedStartsAt: priceChangePrompt.event.starts_at,
      fromPriceDialog: true,
    })
  }

  const safeFeaturedIndex =
    loadedEvents.length > 0 && featuredEventIndex < loadedEvents.length ? featuredEventIndex : 0
  const featuredEvent = loadedEvents.length > 0 ? loadedEvents[safeFeaturedIndex] : null
  const remainingEvents =
    loadedEvents.length > 1
      ? loadedEvents.filter((_, index) => index !== safeFeaturedIndex)
      : []

  // Keep the captured drawer snapshot isolated from background event refreshes while open.
  const selectedDrawerEvent = drawerEventSnapshot
  const isAnyBookingPending =
    pendingBookingEventId !== null || isConfirmingPriceChange || retryingRecoveryKey !== null

  function handleSelectHeroSlide(nextIndex: number) {
    setFeaturedEventIndex(nextIndex)
  }

  return (
    <section
      aria-labelledby="upcoming-events-heading"
      className="dashboard-reveal w-full space-y-6"
    >
      <EventSearchControls
        filterInputs={filterInputs}
        activeFilters={activeRequest.filters}
        validationError={validationError}
        hideClearInActiveBar={state.status === 'loaded' && state.events.length === 0}
        onFilterInputChange={updateFilterField}
        onSearchSubmit={handleSearchSubmit}
        onSelectCategory={handleSelectCategory}
        onRemoveFilter={handleRemoveFilter}
        onClearFilters={handleClearFilters}
      />

      <h2
        id="upcoming-events-heading"
        className="text-sm font-semibold tracking-wide text-[#A3ADC2]"
      >
        Upcoming events
      </h2>

      {(pendingRecoveries.length > 0 || storageUnavailable) && (
        <BookingRecoveryBanner
          records={pendingRecoveries}
          retryingKey={retryingRecoveryKey}
          isAnyBookingPending={isAnyBookingPending}
          errorMessages={recoveryErrors}
          storageUnavailable={storageUnavailable}
          onRetryBooking={(record) => {
            void handleRetryPendingRecovery(record)
          }}
          onViewMyBookings={onOpenMyBookings}
        />
      )}

      {dashboardBookingAlert !== null && (
        <div
          role="alert"
          className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-4 py-3 text-sm text-[#FECDD3]"
        >
          {dashboardBookingAlert}
        </div>
      )}

      {bookingConfirmation !== null && (
        <div
          key={bookingConfirmation.bookingId}
          role="status"
          aria-live="polite"
          className="ticket-stub-reveal relative overflow-hidden rounded-2xl border border-[#34D399]/35 bg-[#161C30] p-5 shadow-[0_20px_50px_-24px_rgba(52,211,153,0.28)]"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#34D399]/40 bg-[#34D399]/15 text-[#34D399]"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path
                    d="M5 13l4 4L19 7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="success-check-draw"
                  />
                </svg>
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#34D399]">
                  Booking Confirmed{' '}
                </p>
                <p className="mt-0.5 text-lg font-bold tracking-tight text-[#F8FAFC]">
                  {bookingConfirmation.eventName}{' '}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-5 border-t border-dashed border-white/15 pt-3 text-sm sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div>
                <span className="block text-xs font-medium text-[#94A3B8]">
                  Booking ID{' '}
                </span>
                <span className="font-mono text-base font-bold text-[#A78BFA] tabular-nums">
                  #{bookingConfirmation.bookingId}{' '}
                </span>
              </div>
              <div>
                <span className="block text-xs font-medium text-[#94A3B8]">
                  Tickets{' '}
                </span>
                <span className="font-semibold text-[#F8FAFC]">
                  {bookingConfirmation.tickets}{' '}
                  {bookingConfirmation.tickets === 1 ? 'ticket' : 'tickets'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {state.status === 'loading' && (
        <div role="status" aria-live="polite" aria-busy="true" className="space-y-6">
          <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-4 text-center">
            <p className="text-sm font-medium text-[#A78BFA]">Loading upcoming events…</p>
          </div>
          <div aria-hidden="true" className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((skeletonIdx) => (
              <div
                key={skeletonIdx}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161C30]"
              >
                <div className="skeleton-shimmer aspect-video w-full" />
                <div className="space-y-3 p-5">
                  <div className="skeleton-shimmer h-5 w-3/4 rounded-md" />
                  <div className="skeleton-shimmer h-4 w-1/2 rounded-md" />
                  <div className="skeleton-shimmer h-4 w-2/3 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-6 py-5 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-[#FECDD3]">{state.message}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="btn-primary-gradient inline-flex shrink-0 items-center justify-center rounded-xl px-5 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'loaded' && state.events.length === 0 && (
        <div className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-[#161C30] px-6 py-14 text-center">
          <div
            aria-hidden="true"
            className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#A78BFA]/25 bg-gradient-to-br from-[#6D4AFF]/25 via-[#5341CF]/20 to-[#22D3EE]/20 text-[#A78BFA]"
          >
            <svg
              viewBox="0 0 24 24"
              width="28"
              height="28"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h8A1.5 1.5 0 0 1 15 8.5V10" />
              <path d="M4 8.5v2a1.5 1.5 0 0 0 0 3v2A1.5 1.5 0 0 0 5.5 17H11" />
              <circle cx="15.5" cy="14.5" r="4" />
              <path d="m20.5 19.5-2.2-2.2" />
            </svg>
          </div>
          <p className="text-lg font-bold tracking-tight text-[#F8FAFC]">
            {hasActiveFilters(activeRequest.filters)
              ? 'No upcoming events match your search filters.'
              : 'No upcoming events yet.'}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[#A3ADC2]">
            {hasActiveFilters(activeRequest.filters)
              ? 'Adjust your event name, venue, category, date, or price criteria, or clear your filters to explore all scheduled live dates.'
              : 'Check back soon as newly announced live dates are added to the schedule.'}
          </p>
          {hasActiveFilters(activeRequest.filters) && (
            <div className="mt-5">
              <button
                type="button"
                onClick={handleClearFilters}
                className="btn-primary-gradient inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30]"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}

      {state.status === 'loaded' && featuredEvent !== null && (
        <div className="space-y-10">
          <FeaturedEventHero
            event={featuredEvent}
            featuredIndex={safeFeaturedIndex}
            totalEvents={loadedEvents.length}
            nowMs={nowMs}
            isAnyBookingPending={isAnyBookingPending}
            bookingError={
              selectedDrawerEvent?.id === featuredEvent.id
                ? null
                : (bookingErrors[featuredEvent.id] ?? null)
            }
            onBookNow={handleOpenBookingDrawer}
            onPreviousSlide={() =>
              handleSelectHeroSlide(
                (safeFeaturedIndex - 1 + loadedEvents.length) % loadedEvents.length,
              )
            }
            onNextSlide={() =>
              handleSelectHeroSlide((safeFeaturedIndex + 1) % loadedEvents.length)
            }
            onSelectSlide={handleSelectHeroSlide}
          />

          {remainingEvents.length > 0 && (
            <section aria-label="More upcoming events" className="space-y-5">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className="text-lg font-bold tracking-tight text-[#F8FAFC] sm:text-xl">
                  More upcoming events
                </h3>
                <span className="text-xs font-medium text-[#94A3B8]">
                  {remainingEvents.length}{' '}
                  {remainingEvents.length === 1 ? 'more event' : 'more events'}
                </span>
              </div>

              <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {remainingEvents.map((event, index) => (
                  <EventDiscoveryCard
                    key={event.id}
                    event={event}
                    cardIndex={index}
                    nowMs={nowMs}
                    bookingError={
                      selectedDrawerEvent?.id === event.id
                        ? null
                        : (bookingErrors[event.id] ?? null)
                    }
                    isAnyBookingPending={isAnyBookingPending}
                    onBookNow={handleOpenBookingDrawer}
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {selectedDrawerEvent !== null && priceChangePrompt === null && (
        <BookingDrawer
          event={selectedDrawerEvent}
          nowMs={nowMs}
          quantityInput={ticketQuantities[selectedDrawerEvent.id] ?? '1'}
          isPending={pendingBookingEventId === selectedDrawerEvent.id}
          errorMessage={bookingErrors[selectedDrawerEvent.id] ?? null}
          storageWarning={storageUnavailable}
          onQuantityChange={handleTicketQuantityChange}
          onClose={handleCloseBookingDrawer}
          onSubmit={(targetEvent) => {
            void handleBookSubmit(targetEvent)
          }}
        />
      )}

      {priceChangePrompt !== null && (
        <PriceChangeDialog
          eventName={priceChangePrompt.event.name}
          quantity={priceChangePrompt.quantity}
          previousVenue={priceChangePrompt.previousVenue}
          updatedVenue={priceChangePrompt.event.venue}
          previousStartsAt={priceChangePrompt.previousStartsAt}
          updatedStartsAt={priceChangePrompt.event.starts_at}
          previousPrice={priceChangePrompt.previousPrice}
          updatedPrice={priceChangePrompt.updatedPrice}
          revisedTotal={priceChangePrompt.revisedTotal}
          isSubmitting={isConfirmingPriceChange}
          errorMessage={priceDialogError}
          onCancel={handleCancelPriceChange}
          onConfirm={() => {
            void handleConfirmPriceChange()
          }}
        />
      )}
    </section>
  )
}
