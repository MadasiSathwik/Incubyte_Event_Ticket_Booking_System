import { type FormEvent, useEffect, useRef, useState } from 'react'
import PriceChangeDialog from './PriceChangeDialog'
import {
  calculateBookingTotalDecimal,
  formatDecimalPrice,
  formatLocalDateTime,
} from './formatting'

export interface UpcomingEvent {
  id: number
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string | number
  seats_available: number
}

interface UpcomingEventsDashboardProps {
  accessToken: string
  onUnauthorized: () => void
}

type EventsLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; events: UpcomingEvent[] }
  | { status: 'error'; message: string }

interface EventSearchFilters {
  name: string
  venue: string
  category: string
  date_from: string
  date_to: string
  min_price: string
  max_price: string
}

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

interface PriceChangePrompt {
  event: UpcomingEvent
  quantity: number
  previousPrice: string
  updatedPrice: string
  revisedTotal: string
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

const SEARCH_INPUT_CLASS_NAME =
  'mt-1.5 block w-full min-w-0 rounded-lg border border-stone-700 bg-[#0d0b09] px-3 py-2 text-base text-[#faf7f2] placeholder:text-stone-500 transition-colors duration-150 focus:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] sm:text-sm'

const FILTER_FIELDS: ReadonlyArray<{
  key: keyof EventSearchFilters
  id: string
  label: string
  type: 'text' | 'date' | 'number'
  placeholder?: string
  min?: string
  step?: string
  inputMode?: 'decimal'
  colSpanClass?: string
}> = [
  {
    key: 'name',
    id: 'event-name-search',
    label: 'Event name',
    type: 'text',
    placeholder: 'Search by event name',
    colSpanClass: 'sm:col-span-2',
  },
  {
    key: 'venue',
    id: 'event-venue-search',
    label: 'Venue',
    type: 'text',
    placeholder: 'Any venue',
  },
  {
    key: 'category',
    id: 'event-category-search',
    label: 'Category',
    type: 'text',
    placeholder: 'Any category',
  },
  {
    key: 'date_from',
    id: 'event-date-from-search',
    label: 'From date',
    type: 'date',
  },
  {
    key: 'date_to',
    id: 'event-date-to-search',
    label: 'To date',
    type: 'date',
  },
  {
    key: 'min_price',
    id: 'event-min-price-search',
    label: 'Minimum price',
    type: 'number',
    min: '0',
    step: '0.01',
    inputMode: 'decimal',
    placeholder: '0.00',
  },
  {
    key: 'max_price',
    id: 'event-max-price-search',
    label: 'Maximum price',
    type: 'number',
    min: '0',
    step: '0.01',
    inputMode: 'decimal',
    placeholder: '0.00',
  },
]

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

  const query = params.toString()
  return query.length > 0 ? `/api/events/search?${query}` : '/api/events'
}

export function formatAvailableSeats(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} available`
}

function hasEventStarted(startsAt: string): boolean {
  const timestamp = Date.parse(startsAt)
  return Number.isNaN(timestamp) ? false : timestamp <= Date.now()
}

function parseTicketQuantity(rawValue: string, seatsAvailable: number): number | null {
  const trimmed = rawValue.trim()
  if (!/^\d+$/.test(trimmed)) {
    return null
  }
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > seatsAvailable) {
    return null
  }
  return parsed
}

export function isUpcomingEvent(value: unknown): value is UpcomingEvent {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'number' &&
    typeof candidate.event_code === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.venue === 'string' &&
    typeof candidate.category === 'string' &&
    typeof candidate.starts_at === 'string' &&
    (typeof candidate.ticket_price === 'string' || typeof candidate.ticket_price === 'number') &&
    typeof candidate.seats_available === 'number'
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

interface EventCardProps {
  event: UpcomingEvent
  quantityInput: string
  bookingError: string | null
  isPendingThisEvent: boolean
  isAnyBookingPending: boolean
  onQuantityChange: (eventId: number, value: string) => void
  onBookSubmit: (event: UpcomingEvent) => void
}

function EventCard({
  event,
  quantityInput,
  bookingError,
  isPendingThisEvent,
  isAnyBookingPending,
  onQuantityChange,
  onBookSubmit,
}: EventCardProps) {
  const isSoldOut = event.seats_available <= 0
  const isStarted = hasEventStarted(event.starts_at)
  const isBookingDisabled = isSoldOut || isStarted || isAnyBookingPending
  const ticketsInputId = `event-tickets-${event.id}`

  function handleFormSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    onBookSubmit(event)
  }

  return (
    <li className="event-card-reveal relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-amber-500/20 bg-[#12100e] p-5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-6">
      <div
        aria-hidden="true"
        className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-60"
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between space-y-5">
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h3 className="min-w-0 text-xl font-extrabold tracking-[-0.02em] text-[#faf7f2] sm:text-2xl">
              {event.name}
            </h3>
            <span className="inline-flex shrink-0 items-center rounded-full border border-amber-400/35 bg-amber-400/10 px-2.5 py-0.5 text-xs font-semibold tracking-wide text-amber-300 capitalize">
              {event.category}
            </span>
          </div>

          <dl className="grid grid-cols-1 gap-3 border-t border-amber-500/15 pt-4 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Venue
              </dt>
              <dd className="mt-1 font-medium text-stone-100">{event.venue}</dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Starts
              </dt>
              <dd className="mt-1 font-medium text-stone-100">
                <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Ticket price
              </dt>
              <dd className="mt-1 font-semibold text-amber-300">
                {formatDecimalPrice(event.ticket_price)}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Available seats
              </dt>
              <dd className="mt-1 font-medium text-stone-100">
                {formatAvailableSeats(event.seats_available)}
              </dd>
            </div>
          </dl>
        </div>

        <form
          onSubmit={handleFormSubmit}
          className="space-y-3 border-t border-amber-500/15 pt-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 sm:w-32">
              <label htmlFor={ticketsInputId} className="block text-sm font-medium text-stone-200">
                Tickets
              </label>
              <input
                id={ticketsInputId}
                name="tickets"
                type="number"
                min={1}
                max={Math.max(1, event.seats_available)}
                step={1}
                inputMode="numeric"
                value={quantityInput}
                onChange={(changeEvent) => onQuantityChange(event.id, changeEvent.target.value)}
                disabled={isSoldOut || isStarted}
                readOnly={isPendingThisEvent}
                className={`${SEARCH_INPUT_CLASS_NAME} disabled:cursor-not-allowed disabled:opacity-50 read-only:opacity-60`}
              />
            </div>

            <button
              type="submit"
              disabled={isBookingDisabled}
              className="inline-flex w-full items-center justify-center rounded-lg bg-amber-400 px-5 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:bg-amber-400/50 sm:w-auto"
            >
              {isPendingThisEvent ? 'Booking…' : 'Book'}
            </button>
          </div>

          {(isSoldOut || isStarted) && (
            <p className="text-xs font-medium text-stone-400">
              {isSoldOut ? 'Sold out — no seats remaining.' : 'This event has already started.'}
            </p>
          )}

          {bookingError !== null && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-sm text-rose-200"
            >
              {bookingError}
            </div>
          )}
        </form>
      </div>
    </li>
  )
}

export default function UpcomingEventsDashboard({
  accessToken,
  onUnauthorized,
}: UpcomingEventsDashboardProps) {
  const [filterInputs, setFilterInputs] = useState<EventSearchFilters>(EMPTY_FILTERS)
  const [validationError, setValidationError] = useState<string | null>(null)
  const [activeRequest, setActiveRequest] = useState<EventsRequest>({
    filters: EMPTY_FILTERS,
    attempt: 0,
    silent: false,
  })
  const [state, setState] = useState<EventsLoadState>({ status: 'loading' })
  const [ticketQuantities, setTicketQuantities] = useState<Record<number, string>>({})
  const [bookingErrors, setBookingErrors] = useState<Record<number, string>>({})
  const [dashboardBookingAlert, setDashboardBookingAlert] = useState<string | null>(null)
  const [pendingBookingEventId, setPendingBookingEventId] = useState<number | null>(null)
  const [bookingConfirmation, setBookingConfirmation] = useState<BookingConfirmation | null>(null)
  const [priceChangePrompt, setPriceChangePrompt] = useState<PriceChangePrompt | null>(null)
  const [priceDialogError, setPriceDialogError] = useState<string | null>(null)
  const [isConfirmingPriceChange, setIsConfirmingPriceChange] = useState(false)

  const latestRequestIdRef = useRef(0)
  const bookingInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const bookTriggerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    let active = true

    const isCurrentRequest = () =>
      active && !controller.signal.aborted && latestRequestIdRef.current === requestId

    async function fetchUpcomingEvents() {
      if (!activeRequest.silent) {
        setState({ status: 'loading' })
      }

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
        setState({ status: 'error', message: result.message })
        return
      }

      setState({ status: 'loaded', events: result.events })
    }

    void fetchUpcomingEvents()

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, activeRequest, onUnauthorized])

  function updateFilterField(key: keyof EventSearchFilters, value: string) {
    setFilterInputs((prev) => ({
      ...prev,
      [key]: value,
    }))
    if (validationError !== null) {
      setValidationError(null)
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const normalized = normalizeFilters(filterInputs)
    const rangeError = validateFilterRanges(normalized)
    if (rangeError !== null) {
      setValidationError(rangeError)
      return
    }

    setValidationError(null)
    setDashboardBookingAlert(null)
    setActiveRequest((prev) => ({
      filters: normalized,
      attempt: prev.attempt + 1,
      silent: false,
    }))
  }

  function handleRetry() {
    setDashboardBookingAlert(null)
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

  function reportBookingFailure(eventId: number, message: string, isVisibleInList: boolean) {
    if (isVisibleInList) {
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

  async function retrieveLatestEventForPriceConflict(
    targetEventId: number,
    filtersSnapshot: EventSearchFilters,
  ): Promise<
    | { outcome: 'unauthorized' }
    | { outcome: 'error'; message: string }
    | { outcome: 'resolved'; event: UpcomingEvent | null; isVisibleInList: boolean }
  > {
    const refreshFailedMessage =
      'Ticket price changed, and the latest event details could not be loaded. Refresh and try again.'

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
    // price increase moved the event outside the customer's active filter thresholds.
    const unfilteredResult = await fetchEventsFromApi('/api/events', accessToken)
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

  async function handlePriceChangeConflict(options: {
    targetEvent: UpcomingEvent
    quantity: number
    previousPrice: string
    fromPriceDialog: boolean
    filtersSnapshot: EventSearchFilters
  }) {
    const resolution = await retrieveLatestEventForPriceConflict(
      options.targetEvent.id,
      options.filtersSnapshot,
    )
    if (!isMountedRef.current) {
      return
    }

    if (resolution.outcome === 'unauthorized') {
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

    if (hasEventStarted(latestEvent.starts_at)) {
      setPriceChangePrompt(null)
      setPriceDialogError(null)
      reportBookingFailure(
        latestEvent.id,
        `${latestEvent.name} has already started.`,
        resolution.isVisibleInList,
      )
      return
    }

    if (latestEvent.seats_available <= 0) {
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

    clearCardBookingError(latestEvent.id)
    setDashboardBookingAlert(null)
    setPriceDialogError(
      options.fromPriceDialog
        ? 'The ticket price changed again before confirmation. Review the updated price below before confirming.'
        : null,
    )
    setPriceChangePrompt({
      event: latestEvent,
      quantity: options.quantity,
      previousPrice: options.previousPrice,
      updatedPrice,
      revisedTotal,
    })
  }

  async function submitBookingRequest(options: {
    targetEvent: UpcomingEvent
    quantity: number
    expectedPrice: string
    fromPriceDialog: boolean
  }) {
    if (bookingInFlightRef.current) {
      return
    }

    const filtersSnapshot = activeRequest.filters
    bookingInFlightRef.current = true
    if (options.fromPriceDialog) {
      setIsConfirmingPriceChange(true)
      setPriceDialogError(null)
    } else {
      setPendingBookingEventId(options.targetEvent.id)
      clearCardBookingError(options.targetEvent.id)
      setDashboardBookingAlert(null)
    }

    try {
      const response = await fetch(`/api/events/${options.targetEvent.id}/book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          tickets: options.quantity,
          expected_ticket_price: options.expectedPrice,
        }),
      })

      if (!isMountedRef.current) {
        return
      }

      if (response.status === 401) {
        setPriceChangePrompt(null)
        setPriceDialogError(null)
        bookTriggerRef.current = null
        onUnauthorized()
        return
      }

      let payload: BookingApiResponse | null = null
      try {
        payload = (await response.json()) as BookingApiResponse
      } catch {
        payload = null
      }

      if (!isMountedRef.current) {
        return
      }

      if (response.status === 409) {
        const conflictDetail =
          typeof payload?.detail === 'string' && payload.detail.trim().length > 0
            ? payload.detail.trim()
            : 'Unable to complete booking due to a seat or schedule conflict.'

        if (/^ticket price has changed$/i.test(conflictDetail)) {
          await handlePriceChangeConflict({
            targetEvent: options.targetEvent,
            quantity: options.quantity,
            previousPrice: options.expectedPrice,
            fromPriceDialog: options.fromPriceDialog,
            filtersSnapshot,
          })
          return
        }

        const refreshResult = await refreshFilteredListSnapshot(filtersSnapshot)
        if (!isMountedRef.current) {
          return
        }
        if (refreshResult.status === 'unauthorized') {
          setPriceChangePrompt(null)
          setPriceDialogError(null)
          bookTriggerRef.current = null
          onUnauthorized()
          return
        }

        const isVisibleInList =
          refreshResult.status === 'loaded'
            ? refreshResult.events.some((item) => item.id === options.targetEvent.id)
            : state.status === 'loaded' &&
              state.events.some((item) => item.id === options.targetEvent.id)

        setPriceChangePrompt(null)
        setPriceDialogError(null)
        reportBookingFailure(options.targetEvent.id, conflictDetail, isVisibleInList)
        return
      }

      if (response.status === 404) {
        const notFoundDetail =
          typeof payload?.detail === 'string' && payload.detail.trim().length > 0
            ? payload.detail.trim()
            : `${options.targetEvent.name} is no longer available for booking.`

        const refreshResult = await refreshFilteredListSnapshot(filtersSnapshot)
        if (!isMountedRef.current) {
          return
        }
        if (refreshResult.status === 'unauthorized') {
          setPriceChangePrompt(null)
          setPriceDialogError(null)
          bookTriggerRef.current = null
          onUnauthorized()
          return
        }

        const isVisibleInList =
          refreshResult.status === 'loaded' &&
          refreshResult.events.some((item) => item.id === options.targetEvent.id)

        setPriceChangePrompt(null)
        setPriceDialogError(null)
        reportBookingFailure(options.targetEvent.id, notFoundDetail, isVisibleInList)
        return
      }

      if (response.status !== 201 && !response.ok) {
        const failureMessage = 'Unable to complete booking. Please try again.'
        if (options.fromPriceDialog) {
          setPriceDialogError(failureMessage)
        } else {
          setCardBookingError(options.targetEvent.id, failureMessage)
        }
        return
      }

      if (typeof payload?.id !== 'number') {
        const malformedMessage = 'Unexpected response from booking service. Please try again.'
        if (options.fromPriceDialog) {
          setPriceDialogError(malformedMessage)
        } else {
          setCardBookingError(options.targetEvent.id, malformedMessage)
        }
        return
      }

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
      if (!isMountedRef.current) {
        return
      }
      const networkMessage = 'Unable to reach the booking service. Check your connection and try again.'
      if (options.fromPriceDialog) {
        setPriceDialogError(networkMessage)
      } else {
        setCardBookingError(options.targetEvent.id, networkMessage)
      }
    } finally {
      bookingInFlightRef.current = false
      if (isMountedRef.current) {
        if (options.fromPriceDialog) {
          setIsConfirmingPriceChange(false)
        } else {
          setPendingBookingEventId(null)
        }
      }
    }
  }

  async function handleBookSubmit(event: UpcomingEvent) {
    if (bookingInFlightRef.current) {
      return
    }

    if (event.seats_available <= 0 || hasEventStarted(event.starts_at)) {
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

    bookTriggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null

    await submitBookingRequest({
      targetEvent: event,
      quantity,
      expectedPrice: formatDecimalPrice(event.ticket_price),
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
      fromPriceDialog: true,
    })
  }

  return (
    <section
      aria-labelledby="upcoming-events-heading"
      className="dashboard-reveal w-full space-y-6"
    >
      <div className="border-b border-amber-500/20 pb-4">
        <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
          Box Office Schedule
        </p>
        <h2
          id="upcoming-events-heading"
          className="mt-1.5 text-2xl font-black tracking-[-0.03em] text-[#faf7f2] uppercase sm:text-3xl"
        >
          Upcoming events
        </h2>
      </div>

      <form
        aria-label="Search upcoming events"
        onSubmit={handleSearchSubmit}
        className="space-y-4 rounded-2xl border border-amber-500/20 bg-[#12100e] p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FILTER_FIELDS.map((field) => (
            <div key={field.key} className={`min-w-0 ${field.colSpanClass ?? ''}`}>
              <label htmlFor={field.id} className="block text-sm font-medium text-stone-200">
                {field.label}
              </label>
              <input
                id={field.id}
                name={field.key}
                type={field.type}
                min={field.min}
                step={field.step}
                inputMode={field.inputMode}
                value={filterInputs[field.key]}
                onChange={(event) => updateFilterField(field.key, event.target.value)}
                placeholder={field.placeholder}
                className={SEARCH_INPUT_CLASS_NAME}
              />
            </div>
          ))}
        </div>

        {validationError !== null && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
          >
            {validationError}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] sm:w-auto"
          >
            Search
          </button>
        </div>
      </form>

      {dashboardBookingAlert !== null && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 text-sm text-rose-200"
        >
          {dashboardBookingAlert}
        </div>
      )}

      {bookingConfirmation !== null && (
        <div
          key={bookingConfirmation.bookingId}
          role="status"
          aria-live="polite"
          className="ticket-stub-reveal relative overflow-hidden rounded-2xl border border-amber-400/45 bg-[#16130f] p-5 shadow-[0_20px_50px_-24px_rgba(245,158,11,0.35)]"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-[0.22em] text-amber-300 uppercase">
                Booking Confirmed{' '}
              </p>
              <p className="mt-1 text-lg font-extrabold tracking-tight text-[#faf7f2]">
                {bookingConfirmation.eventName}{' '}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-5 border-t border-dashed border-amber-400/30 pt-3 text-sm sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div>
                <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Booking ID{' '}
                </span>
                <span className="font-mono text-base font-bold text-amber-300">
                  #{bookingConfirmation.bookingId}{' '}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Tickets{' '}
                </span>
                <span className="font-semibold text-[#faf7f2]">
                  {bookingConfirmation.tickets}{' '}
                  {bookingConfirmation.tickets === 1 ? 'ticket' : 'tickets'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {state.status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center"
        >
          <p className="text-sm font-medium text-amber-200">Loading upcoming events…</p>
        </div>
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-rose-500/40 bg-rose-950/35 px-6 py-5 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-rose-200">{state.message}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e]"
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'loaded' && state.events.length === 0 && (
        <div className="rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center">
          <p className="text-base font-medium text-stone-300">
            {hasActiveFilters(activeRequest.filters)
              ? 'No upcoming events match your search filters.'
              : 'No upcoming events yet.'}
          </p>
        </div>
      )}

      {state.status === 'loaded' && state.events.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
          {state.events.map((event) => (
            <EventCard
              key={event.id}
              event={event}
              quantityInput={ticketQuantities[event.id] ?? '1'}
              bookingError={bookingErrors[event.id] ?? null}
              isPendingThisEvent={pendingBookingEventId === event.id}
              isAnyBookingPending={pendingBookingEventId !== null || isConfirmingPriceChange}
              onQuantityChange={handleTicketQuantityChange}
              onBookSubmit={handleBookSubmit}
            />
          ))}
        </ul>
      )}

      {priceChangePrompt !== null && (
        <PriceChangeDialog
          eventName={priceChangePrompt.event.name}
          quantity={priceChangePrompt.quantity}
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
