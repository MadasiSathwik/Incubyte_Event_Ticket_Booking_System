import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'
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
  onLoadedEventsChange?: (events: UpcomingEvent[] | null) => void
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

export function resolveEffectiveReleaseStatus(event: UpcomingEvent): 'scheduled' | 'released' {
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
      badgeClass: 'border-[#22D3EE]/35 bg-[#101525]/85 text-[#22D3EE]',
      dotClass: 'bg-[#22D3EE]',
    }
  }
  if (event.seats_available <= 0) {
    return {
      label: 'Sold out',
      badgeClass: 'border-[#FB7185]/40 bg-[#101525]/85 text-[#FECDD3]',
      dotClass: 'bg-[#FB7185]',
    }
  }
  return {
    label: 'Booking open',
    badgeClass: 'border-[#34D399]/35 bg-[#101525]/85 text-[#A7F3D0]',
    dotClass: 'bg-[#34D399]',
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
  cardIndex?: number
  activeMode: 'edit' | 'addSeats' | 'delete' | null
  isMutating: boolean
  onEditEvent: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onAddSeats: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
  onDeleteEvent: (event: UpcomingEvent, triggerElement: HTMLButtonElement) => void
}

function AdminEventCard({
  event,
  cardIndex = 0,
  activeMode,
  isMutating,
  onEditEvent,
  onAddSeats,
  onDeleteEvent,
}: AdminEventCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const preferredSrc = resolveEventArtwork(event.category, {
    eventCode: event.event_code,
    eventName: event.name,
    eventId: event.id,
  })
  const imageSrc = failedSrc === preferredSrc ? FALLBACK_EVENT_ARTWORK : preferredSrc

  const isEditing = activeMode === 'edit'
  const isAddingSeats = activeMode === 'addSeats'
  const isDeleting = activeMode === 'delete'
  const isHighlighted = activeMode !== null
  const effectiveRelease = resolveEffectiveReleaseStatus(event)
  const releaseIndicator = getReleaseIndicator(event)
  const cardStyle = { '--card-index': cardIndex } as CSSProperties

  return (
    <li
      style={cardStyle}
      className={`event-card-reveal group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-[#161C30] shadow-[0_18px_48px_-22px_rgba(8,11,20,0.9)] transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-1 hover:border-[#6D4AFF]/55 hover:shadow-[0_24px_56px_-18px_rgba(109,74,255,0.28)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${
        isHighlighted ? 'border-[#6D4AFF]/75 ring-1 ring-[#6D4AFF]/40' : 'border-white/[0.08]'
      }`}
    >
      <div>
        <div className="relative h-36 w-full overflow-hidden bg-[#080B14] sm:h-40">
          <img
            src={imageSrc}
            alt=""
            onError={() => setFailedSrc(preferredSrc)}
            className="discovery-card-image h-full w-full object-cover object-[50%_20%] opacity-90"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161C30] via-[#161C30]/35 to-[#080B14]/45"
          />

          <div className="absolute inset-x-3.5 top-3.5 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-full border border-[#A78BFA]/35 bg-[#101525]/82 px-2.5 py-0.5 text-xs font-medium text-[#A78BFA] capitalize backdrop-blur-xs">
              {event.category}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold backdrop-blur-xs ${releaseIndicator.badgeClass}`}
            >
              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${releaseIndicator.dotClass}`} />
              {releaseIndicator.label}
            </span>
          </div>
        </div>

        <div className="space-y-4 px-5 pt-3.5 pb-4">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold text-[#A78BFA]">{event.event_code}</p>
            <h4 className="mt-1 break-words text-lg leading-snug font-bold tracking-tight text-[#F8FAFC]">
              {event.name}
            </h4>
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-white/[0.06] bg-[#101525] p-3.5 text-sm sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs font-medium text-[#94A3B8]">Venue</dt>
              <dd className="mt-0.5 break-words font-medium text-[#F8FAFC]">{event.venue}</dd>
            </div>

            <div className="min-w-0">
              <dt className="text-xs font-medium text-[#94A3B8]">Starts</dt>
              <dd className="mt-0.5 font-medium text-[#F8FAFC]">
                <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-xs font-medium text-[#94A3B8]">Ticket price</dt>
              <dd className="mt-0.5 font-semibold text-[#A78BFA] tabular-nums">
                {formatAdminPriceDisplay(event.ticket_price)}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-xs font-medium text-[#94A3B8]">Available seats</dt>
              <dd
                className={`mt-0.5 font-semibold tabular-nums ${
                  event.seats_available === 0
                    ? 'text-[#FB7185]'
                    : event.seats_available <= 10
                      ? 'text-[#FB923C]'
                      : 'text-[#34D399]'
                }`}
              >
                <span>{formatAvailableSeats(event.seats_available)}</span>
              </dd>
            </div>

            {effectiveRelease === 'scheduled' &&
              typeof event.booking_opens_at === 'string' &&
              event.booking_opens_at.trim().length > 0 && (
                <div className="min-w-0 border-t border-white/[0.06] pt-2.5 sm:col-span-2">
                  <dt className="text-xs font-medium text-[#94A3B8]">Booking opens</dt>
                  <dd className="mt-0.5 font-medium text-[#22D3EE]">
                    <time dateTime={event.booking_opens_at}>
                      {formatLocalDateTime(event.booking_opens_at)}
                    </time>
                  </dd>
                </div>
              )}
          </dl>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] bg-[#101525]/80 px-5 py-3.5">
        <span className="text-xs font-medium text-[#94A3B8]">
          {isEditing
            ? 'Editing details'
            : isAddingSeats
              ? 'Adding seats'
              : isDeleting
                ? 'Confirming deletion'
                : 'Inventory & schedule'}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isMutating}
            aria-pressed={isAddingSeats}
            onClick={(clickEvent) => onAddSeats(event, clickEvent.currentTarget)}
            className={`inline-flex items-center justify-center rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed disabled:opacity-60 ${
              isAddingSeats
                ? 'btn-primary-gradient'
                : 'border border-white/10 bg-[#1C2440] text-[#F8FAFC] hover:border-[#A78BFA]/45 hover:bg-[#253054]'
            }`}
          >
            Add seats
          </button>
          <button
            type="button"
            disabled={isMutating}
            aria-pressed={isEditing}
            onClick={(clickEvent) => onEditEvent(event, clickEvent.currentTarget)}
            className={`inline-flex items-center justify-center rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed disabled:opacity-60 ${
              isEditing
                ? 'btn-primary-gradient'
                : 'border border-white/10 bg-[#1C2440] text-[#F8FAFC] hover:border-[#A78BFA]/45 hover:bg-[#253054]'
            }`}
          >
            Edit
          </button>
          <button
            type="button"
            disabled={isMutating}
            aria-pressed={isDeleting}
            onClick={(clickEvent) => onDeleteEvent(event, clickEvent.currentTarget)}
            className={`inline-flex items-center justify-center rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed disabled:opacity-60 ${
              isDeleting
                ? 'border-rose-500 bg-rose-600 text-white'
                : 'border-[#FB7185]/30 bg-[#FB7185]/10 text-[#FECDD3] hover:border-[#FB7185]/60 hover:bg-[#FB7185]/20'
            }`}
          >
            Delete
          </button>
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
  onLoadedEventsChange,
}: AdminEventListProps) {
  const [state, setState] = useState<AdminEventsLoadState>({ status: 'loading' })
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [retryAttempt, setRetryAttempt] = useState(0)

  const latestRequestIdRef = useRef(0)
  const hasLoadedEventsRef = useRef(false)
  const latestLoadedEventsRef = useRef<UpcomingEvent[] | null>(null)
  const onLoadedEventsChangeRef = useRef(onLoadedEventsChange)
  const previousTokenRef = useRef<string | null>(null)
  const previousRetryRef = useRef(0)
  const lastAppliedPatchSeqRef = useRef(0)
  const lastAppliedRemovalSeqRef = useRef(0)
  const lastAppliedUpdateSeqRef = useRef(0)

  useEffect(() => {
    onLoadedEventsChangeRef.current = onLoadedEventsChange
  }, [onLoadedEventsChange])

  useEffect(() => {
    if (seatPatch === null || seatPatch.sequence === lastAppliedPatchSeqRef.current) {
      return
    }
    lastAppliedPatchSeqRef.current = seatPatch.sequence
    const currentEvents = latestLoadedEventsRef.current
    if (currentEvents === null) {
      return
    }
    const nextEvents = currentEvents.map((item) =>
      item.id === seatPatch.eventId ? { ...item, seats_available: seatPatch.seatsAvailable } : item,
    )
    latestLoadedEventsRef.current = nextEvents
    setState({ status: 'loaded', events: nextEvents })
    onLoadedEventsChangeRef.current?.(nextEvents)
  }, [seatPatch])

  useEffect(() => {
    if (
      removedEventPatch === null ||
      removedEventPatch.sequence === lastAppliedRemovalSeqRef.current
    ) {
      return
    }
    lastAppliedRemovalSeqRef.current = removedEventPatch.sequence
    const currentEvents = latestLoadedEventsRef.current
    if (currentEvents === null) {
      return
    }
    const nextEvents = currentEvents.filter((item) => item.id !== removedEventPatch.eventId)
    latestLoadedEventsRef.current = nextEvents
    setState({ status: 'loaded', events: nextEvents })
    onLoadedEventsChangeRef.current?.(nextEvents)
  }, [removedEventPatch])

  useEffect(() => {
    if (
      updatedEventPatch === null ||
      updatedEventPatch.sequence === lastAppliedUpdateSeqRef.current
    ) {
      return
    }
    lastAppliedUpdateSeqRef.current = updatedEventPatch.sequence
    const currentEvents = latestLoadedEventsRef.current
    if (currentEvents === null) {
      return
    }
    const nextEvents = currentEvents.map((item) => {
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
    })
    latestLoadedEventsRef.current = nextEvents
    setState({ status: 'loaded', events: nextEvents })
    onLoadedEventsChangeRef.current?.(nextEvents)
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
        latestLoadedEventsRef.current = null
        setState({ status: 'loading' })
        onLoadedEventsChangeRef.current?.(null)
      }

      const applyLoadFailure = (message: string) => {
        if (useSilentRefresh && hasLoadedEventsRef.current) {
          setRefreshError(message)
        } else {
          hasLoadedEventsRef.current = false
          latestLoadedEventsRef.current = null
          setState({ status: 'error', message })
          onLoadedEventsChangeRef.current?.(null)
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
        latestLoadedEventsRef.current = payload
        setRefreshError(null)
        setState({ status: 'loaded', events: payload })
        onLoadedEventsChangeRef.current?.(payload)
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
          <p className="text-xs font-semibold text-[#22D3EE]">Schedule Catalog</p>
          <h3 className="mt-1 text-lg font-bold tracking-tight text-[#F8FAFC] sm:text-xl">
            Scheduled events
          </h3>
        </div>
        {state.status === 'loaded' && (
          <p className="text-xs font-medium text-[#94A3B8]">
            {state.events.length} {state.events.length === 1 ? 'upcoming event' : 'upcoming events'}
          </p>
        )}
      </div>

      {refreshError !== null && (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-5 py-4 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-[#FECDD3]">{refreshError}</p>
          <button
            type="button"
            onClick={handleRetry}
            className="btn-primary-gradient inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30]"
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'loading' && (
        <div role="status" aria-live="polite" aria-busy="true" className="space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-4 text-center">
            <p className="text-sm font-medium text-[#A78BFA]">Loading scheduled events…</p>
          </div>
          <div aria-hidden="true" className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((skeletonIdx) => (
              <div
                key={skeletonIdx}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161C30]"
              >
                <div className="skeleton-shimmer h-36 w-full" />
                <div className="space-y-3 p-5">
                  <div className="skeleton-shimmer h-5 w-3/4 rounded-md" />
                  <div className="skeleton-shimmer h-4 w-1/2 rounded-md" />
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
            className="btn-primary-gradient inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30]"
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'loaded' && state.events.length === 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-10 text-center">
          <p className="text-base font-semibold text-[#F8FAFC]">No upcoming events scheduled yet.</p>
          <p className="mt-1 text-sm text-[#A3ADC2]">
            Use Create event above to publish a new event to the box office.
          </p>
        </div>
      )}

      {state.status === 'loaded' && state.events.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
          {state.events.map((event, index) => (
            <AdminEventCard
              key={event.id}
              event={event}
              cardIndex={index}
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

