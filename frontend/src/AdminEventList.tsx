import { useEffect, useRef, useState } from 'react'
import { formatDecimalPrice, formatIndianDecimalPrice, formatLocalDateTime } from './formatting'
import {
  formatAvailableSeats,
  isUpcomingEvent,
  type UpcomingEvent,
} from './UpcomingEventsDashboard'

export interface AdminEventRefreshRequest {
  attempt: number
  silent: boolean
}

export interface AdminEventSeatPatch {
  eventId: number
  seatsAvailable: number
  sequence: number
}

export interface AdminEventRemovalPatch {
  eventId: number
  sequence: number
}

export interface AdminEventUpdatePatch {
  eventId: number
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string
  seats_available: number
  booking_opens_at?: string | null
  sequence: number
}

export type AdminCardAction = {
  eventId: number
  mode: 'edit' | 'addSeats' | 'delete'
}

interface AdminEventListProps {
  accessToken: string
  refreshRequest: AdminEventRefreshRequest
  seatPatch: AdminEventSeatPatch | null
  removedEventPatch: AdminEventRemovalPatch | null
  updatedEventPatch: AdminEventUpdatePatch | null
  activeCardAction: AdminCardAction | null
  isMutating: boolean
  onEditEvent: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onAddSeats: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onDeleteEvent: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onUnauthorized: () => void
}

type AdminEventsLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; events: UpcomingEvent[] }
  | { status: 'error'; message: string }

interface ReleaseIndicatorStyle {
  label: string
  badgeClass: string
  dotClass: string
}

function resolveEffectiveReleaseStatus(event: UpcomingEvent): 'scheduled' | 'released' {
  if (event.release_status === 'scheduled' || event.release_status === 'released') {
    return event.release_status
  }
  if (typeof event.booking_opens_at === 'string' && event.booking_opens_at.trim().length > 0) {
    const opensAtMs = Date.parse(event.booking_opens_at)
    if (!Number.isNaN(opensAtMs) && opensAtMs > Date.now()) {
      return 'scheduled'
    }
  }
  return 'released'
}

function getReleaseIndicator(event: UpcomingEvent): ReleaseIndicatorStyle {
  if (resolveEffectiveReleaseStatus(event) === 'scheduled') {
    return {
      label: 'Scheduled',
      badgeClass: 'border-sky-400/45 bg-sky-500/15 text-sky-200',
      dotClass: 'bg-sky-300',
    }
  }
  if (event.seats_available <= 0) {
    return {
      label: 'Sold out',
      badgeClass: 'border-rose-500/40 bg-rose-950/45 text-rose-200',
      dotClass: 'bg-rose-400',
    }
  }
  return {
    label: 'Booking open',
    badgeClass: 'border-emerald-500/35 bg-emerald-950/40 text-emerald-200',
    dotClass: 'bg-emerald-400',
  }
}

function formatAdminPriceDisplay(ticketPrice: string | number): string {
  const normalized = formatDecimalPrice(ticketPrice)
  if (normalized === '0.00') {
    return 'Free (₹0.00)'
  }
  return `₹${formatIndianDecimalPrice(normalized)}`
}

interface AdminEventCardProps {
  event: UpcomingEvent
  activeMode: 'edit' | 'addSeats' | 'delete' | null
  isMutating: boolean
  onEditEvent: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onAddSeats: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onDeleteEvent: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
}

function AdminEventCard({
  event,
  activeMode,
  isMutating,
  onEditEvent,
  onAddSeats,
  onDeleteEvent,
}: AdminEventCardProps) {
  const isEditing = activeMode === 'edit'
  const isAddingSeats = activeMode === 'addSeats'
  const isDeleting = activeMode === 'delete'
  const isHighlighted = activeMode !== null
  const effectiveRelease = resolveEffectiveReleaseStatus(event)
  const releaseIndicator = getReleaseIndicator(event)

  return (
    <li
      className={`event-card-reveal relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-[#12100e] p-5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-amber-400/45 hover:shadow-[0_28px_72px_-24px_rgba(245,158,11,0.22)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-6 ${
        isHighlighted ? 'border-amber-400/65' : 'border-amber-500/20'
      }`}
    >
      <div
        aria-hidden="true"
        className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-60"
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between space-y-4">
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-xs font-semibold tracking-[0.16em] text-amber-300 uppercase">
                {event.event_code}
              </p>
              <h4 className="mt-1 break-words text-lg leading-snug font-extrabold tracking-[-0.02em] text-[#faf7f2] sm:text-xl">
                {event.name}
              </h4>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
              <span className="inline-flex items-center rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-amber-300 capitalize">
                {event.category}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase ${releaseIndicator.badgeClass}`}
              >
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${releaseIndicator.dotClass}`} />
                {releaseIndicator.label}
              </span>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-3 border-t border-amber-500/15 pt-4 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Venue
              </dt>
              <dd className="mt-1 break-words font-medium text-stone-100">{event.venue}</dd>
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
              <dd className="mt-1 font-semibold text-amber-300 tabular-nums">
                {formatAdminPriceDisplay(event.ticket_price)}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Available seats
              </dt>
              <dd
                className={`mt-1 font-medium tabular-nums ${
                  event.seats_available === 0
                    ? 'text-rose-200'
                    : event.seats_available <= 10
                      ? 'text-amber-200'
                      : 'text-stone-100'
                }`}
              >
                <span>{formatAvailableSeats(event.seats_available)}</span>
              </dd>
            </div>

            {effectiveRelease === 'scheduled' &&
              typeof event.booking_opens_at === 'string' &&
              event.booking_opens_at.trim().length > 0 && (
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                    Booking opens
                  </dt>
                  <dd className="mt-1 font-medium text-sky-200">
                    <time dateTime={event.booking_opens_at}>
                      {formatLocalDateTime(event.booking_opens_at)}
                    </time>
                  </dd>
                </div>
              )}
          </dl>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-amber-500/15 pt-4">
          <span className="text-xs font-medium text-stone-400">
            {isEditing
              ? 'Editing details'
              : isAddingSeats
                ? 'Adding seats'
                : isDeleting
                  ? 'Confirming deletion'
                  : 'Schedule & pricing'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isMutating}
              aria-pressed={isAddingSeats}
              onClick={(clickEvent) => onAddSeats(event, clickEvent.currentTarget)}
              className={`inline-flex items-center justify-center rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-wide uppercase transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:opacity-60 ${
                isAddingSeats
                  ? 'bg-amber-400 text-[#090807]'
                  : 'border border-amber-500/40 bg-transparent text-amber-200 hover:border-amber-400 hover:bg-amber-400/10'
              }`}
            >
              Add seats
            </button>
            <button
              type="button"
              disabled={isMutating}
              aria-pressed={isEditing}
              onClick={(clickEvent) => onEditEvent(event, clickEvent.currentTarget)}
              className={`inline-flex items-center justify-center rounded-lg px-4 py-1.5 text-xs font-semibold tracking-wide uppercase transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:opacity-60 ${
                isEditing
                  ? 'bg-amber-400 text-[#090807]'
                  : 'border border-amber-500/40 bg-transparent text-amber-200 hover:border-amber-400 hover:bg-amber-400/10'
              }`}
            >
              Edit
            </button>
            <button
              type="button"
              disabled={isMutating}
              aria-pressed={isDeleting}
              onClick={(clickEvent) => onDeleteEvent(event, clickEvent.currentTarget)}
              className="inline-flex items-center justify-center rounded-lg border border-rose-500/45 bg-rose-950/25 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-rose-200 uppercase transition-colors duration-150 hover:border-rose-400 hover:bg-rose-900/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:opacity-60"
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    </li>
  )
}

export default function AdminEventList({
  accessToken,
  refreshRequest,
  seatPatch,
  removedEventPatch,
  updatedEventPatch,
  activeCardAction,
  isMutating,
  onEditEvent,
  onAddSeats,
  onDeleteEvent,
  onUnauthorized,
}: AdminEventListProps) {
  const [state, setState] = useState<AdminEventsLoadState>({ status: 'loading' })
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [retryAttempt, setRetryAttempt] = useState(0)

  const latestRequestIdRef = useRef(0)
  const hasLoadedEventsRef = useRef(false)
  const previousTokenRef = useRef<string | null>(null)
  const previousRetryRef = useRef(0)
  const lastAppliedPatchSeqRef = useRef(0)
  const lastAppliedRemovalSeqRef = useRef(0)
  const lastAppliedUpdateSeqRef = useRef(0)

  useEffect(() => {
    if (seatPatch === null || seatPatch.sequence === lastAppliedPatchSeqRef.current) {
      return
    }
    lastAppliedPatchSeqRef.current = seatPatch.sequence
    setState((prev) => {
      if (prev.status !== 'loaded') {
        return prev
      }
      return {
        status: 'loaded',
        events: prev.events.map((item) =>
          item.id === seatPatch.eventId
            ? { ...item, seats_available: seatPatch.seatsAvailable }
            : item,
        ),
      }
    })
  }, [seatPatch])

  useEffect(() => {
    if (
      removedEventPatch === null ||
      removedEventPatch.sequence === lastAppliedRemovalSeqRef.current
    ) {
      return
    }
    lastAppliedRemovalSeqRef.current = removedEventPatch.sequence
    setState((prev) => {
      if (prev.status !== 'loaded') {
        return prev
      }
      return {
        status: 'loaded',
        events: prev.events.filter((item) => item.id !== removedEventPatch.eventId),
      }
    })
  }, [removedEventPatch])

  useEffect(() => {
    if (
      updatedEventPatch === null ||
      updatedEventPatch.sequence === lastAppliedUpdateSeqRef.current
    ) {
      return
    }
    lastAppliedUpdateSeqRef.current = updatedEventPatch.sequence
    setState((prev) => {
      if (prev.status !== 'loaded') {
        return prev
      }
      return {
        status: 'loaded',
        events: prev.events.map((item) => {
          if (item.id !== updatedEventPatch.eventId) {
            return item
          }
          const hasUpdatedRelease = Object.prototype.hasOwnProperty.call(
            updatedEventPatch,
            'booking_opens_at',
          )
          const nextBookingOpensAt = hasUpdatedRelease
            ? (updatedEventPatch.booking_opens_at ?? null)
            : item.booking_opens_at
          const nextReleaseStatus = hasUpdatedRelease
            ? resolveEffectiveReleaseStatus({
                ...item,
                release_status: undefined,
                booking_opens_at: nextBookingOpensAt,
              })
            : item.release_status

          return {
            ...item,
            event_code: updatedEventPatch.event_code,
            name: updatedEventPatch.name,
            venue: updatedEventPatch.venue,
            category: updatedEventPatch.category,
            starts_at: updatedEventPatch.starts_at,
            ticket_price: updatedEventPatch.ticket_price,
            seats_available: updatedEventPatch.seats_available,
            ...(hasUpdatedRelease
              ? {
                  booking_opens_at: nextBookingOpensAt,
                  release_status: nextReleaseStatus,
                }
              : {}),
          }
        }),
      }
    })
  }, [updatedEventPatch])

  useEffect(() => {
    const tokenChanged = previousTokenRef.current !== accessToken
    previousTokenRef.current = accessToken

    const isExplicitRetry = previousRetryRef.current !== retryAttempt
    previousRetryRef.current = retryAttempt

    if (tokenChanged) {
      hasLoadedEventsRef.current = false
    }

    const useSilentRefresh =
      !tokenChanged && !isExplicitRetry && refreshRequest.silent && hasLoadedEventsRef.current

    const controller = new AbortController()
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    let active = true

    const isCurrentRequest = () =>
      active && !controller.signal.aborted && latestRequestIdRef.current === requestId

    async function fetchAdminEvents() {
      setRefreshError(null)
      if (!useSilentRefresh) {
        hasLoadedEventsRef.current = false
        setState({ status: 'loading' })
      }

      const applyLoadFailure = (message: string) => {
        if (useSilentRefresh && hasLoadedEventsRef.current) {
          setRefreshError(message)
        } else {
          hasLoadedEventsRef.current = false
          setState({ status: 'error', message })
        }
      }

      try {
        const response = await fetch('/api/events?include_release=true', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: controller.signal,
        })

        if (!isCurrentRequest()) {
          return
        }

        if (response.status === 401) {
          onUnauthorized()
          return
        }

        if (!response.ok) {
          applyLoadFailure('Unable to load scheduled events. Please try again.')
          return
        }

        let payload: unknown = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }

        if (!isCurrentRequest()) {
          return
        }

        if (!Array.isArray(payload) || !payload.every(isUpcomingEvent)) {
          applyLoadFailure('Received an unexpected event list response. Please try again.')
          return
        }

        hasLoadedEventsRef.current = true
        setRefreshError(null)
        setState({ status: 'loaded', events: payload })
      } catch {
        if (!isCurrentRequest()) {
          return
        }
        applyLoadFailure('Unable to reach the events service. Check your connection and try again.')
      }
    }

    void fetchAdminEvents()

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onUnauthorized, refreshRequest, retryAttempt])

  function handleRetry() {
    setRetryAttempt((prev) => prev + 1)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.22em] text-amber-300/85 uppercase">
            Schedule Catalog
          </p>
          <h3 className="mt-1 text-lg font-extrabold tracking-tight text-[#faf7f2] sm:text-xl">
            Scheduled events
          </h3>
        </div>
        {state.status === 'loaded' && (
          <p className="text-xs font-medium tracking-wide text-stone-400 uppercase">
            {state.events.length} {state.events.length === 1 ? 'upcoming event' : 'upcoming events'}
          </p>
        )}
      </div>

      {refreshError !== null && (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-rose-500/40 bg-rose-950/35 px-5 py-4 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-rose-200">{refreshError}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e]"
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'loading' && (
        <div
          aria-live="polite"
          aria-busy="true"
          className="rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center"
        >
          <p className="text-sm font-medium text-amber-200">Loading scheduled events…</p>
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
          <p className="text-base font-medium text-stone-300">No upcoming events scheduled yet.</p>
          <p className="mt-1 text-sm text-stone-400">
            Use Create event above to publish a new event to the box office.
          </p>
        </div>
      )}

      {state.status === 'loaded' && state.events.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
          {state.events.map((event) => (
            <AdminEventCard
              key={event.id}
              event={event}
              activeMode={
                activeCardAction !== null && activeCardAction.eventId === event.id
                  ? activeCardAction.mode
                  : null
              }
              isMutating={isMutating}
              onEditEvent={onEditEvent}
              onAddSeats={onAddSeats}
              onDeleteEvent={onDeleteEvent}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

