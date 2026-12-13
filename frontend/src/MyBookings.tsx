import { useEffect, useRef, useState } from 'react'
import BookingTicketCard from './BookingTicketCard'
import CancelBookingDialog from './CancelBookingDialog'
import {
  classifyBooking,
  type CustomerBookingRecord,
  filterBookings,
  getNextStartBoundaryMs,
  getTicketFilterCounts,
  isBookingCancellable,
  isCustomerBookingRecord,
  type TicketWalletFilter,
} from './ticketWallet'

export type BookingRecord = CustomerBookingRecord

interface MyBookingsProps {
  accessToken: string
  onUnauthorized: () => void
  onBackToEvents: () => void
}

type BookingsLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; bookings: CustomerBookingRecord[] }
  | { status: 'error'; message: string }

interface CancelApiResponse {
  id?: unknown
  status?: unknown
  detail?: unknown
}

const MAX_TIMEOUT_MS = 2_147_483_647

const FILTER_OPTIONS: ReadonlyArray<{ key: TicketWalletFilter; label: string }> = [
  { key: 'all', label: 'All Bookings' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'past', label: 'Past' },
  { key: 'cancelled', label: 'Cancelled' },
]

function getEmptyFilterCopy(filter: TicketWalletFilter): { title: string; detail: string } {
  if (filter === 'upcoming') {
    return {
      title: 'No upcoming bookings.',
      detail: 'Select All Bookings above to review your past or cancelled reservations.',
    }
  }
  if (filter === 'past') {
    return {
      title: 'No past bookings yet.',
      detail: 'Confirmed bookings move here automatically once an event begins.',
    }
  }
  if (filter === 'cancelled') {
    return {
      title: 'No cancelled bookings.',
      detail: 'You have not cancelled any event reservations.',
    }
  }
  return {
    title: 'No bookings match this filter.',
    detail: 'Select All Bookings above to see every ticket in your wallet.',
  }
}

export default function MyBookings({
  accessToken,
  onUnauthorized,
  onBackToEvents,
}: MyBookingsProps) {
  const [state, setState] = useState<BookingsLoadState>({ status: 'loading' })
  const [reloadRequest, setReloadRequest] = useState({ attempt: 0, silent: false })
  const [activeFilter, setActiveFilter] = useState<TicketWalletFilter>('all')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [boundaryTick, setBoundaryTick] = useState(0)
  const [dialogBooking, setDialogBooking] = useState<CustomerBookingRecord | null>(null)
  const [isCancelling, setIsCancelling] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null)
  const [actionAlert, setActionAlert] = useState<string | null>(null)
  const [ineligibleReasons, setIneligibleReasons] = useState<Record<number, string>>({})

  const latestRequestIdRef = useRef(0)
  const sessionEpochRef = useRef(0)
  const cancelInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const cancelTriggerRef = useRef<HTMLButtonElement | null>(null)
  const feedbackRef = useRef<HTMLDivElement | null>(null)
  const actionAlertRef = useRef<HTMLDivElement | null>(null)
  const confirmedCancellationsRef = useRef<Map<number, string>>(new Map())

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  // Reset wallet state cleanly whenever the authenticated token changes.
  useEffect(() => {
    sessionEpochRef.current += 1
    latestRequestIdRef.current += 1
    cancelInFlightRef.current = false
    cancelTriggerRef.current = null
    confirmedCancellationsRef.current.clear()
    setState({ status: 'loading' })
    setActiveFilter('all')
    setDialogBooking(null)
    setIsCancelling(false)
    setDialogError(null)
    setFeedbackNotice(null)
    setActionAlert(null)
    setIneligibleReasons({})
    setNowMs(Date.now())
  }, [accessToken])

  useEffect(() => {
    const controller = new AbortController()
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    const requestEpoch = sessionEpochRef.current
    let active = true

    const isCurrentRequest = () =>
      active &&
      !controller.signal.aborted &&
      isMountedRef.current &&
      latestRequestIdRef.current === requestId &&
      sessionEpochRef.current === requestEpoch

    async function fetchMyBookings() {
      if (!reloadRequest.silent) {
        setState({ status: 'loading' })
      }

      try {
        const response = await fetch('/api/bookings/me?include_event=true', {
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
          setState((prev) =>
            reloadRequest.silent && prev.status === 'loaded'
              ? prev
              : {
                  status: 'error',
                  message: 'Unable to load your bookings. Please try again.',
                },
          )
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

        if (!Array.isArray(payload) || !payload.every(isCustomerBookingRecord)) {
          setState((prev) =>
            reloadRequest.silent && prev.status === 'loaded'
              ? prev
              : {
                  status: 'error',
                  message: 'Received an unexpected bookings response. Please try again.',
                },
          )
          return
        }

        const reconciledBookings = payload.map((item) => {
          const confirmedStatus = confirmedCancellationsRef.current.get(item.id)
          if (confirmedStatus !== undefined && item.status !== confirmedStatus) {
            return {
              ...item,
              status: confirmedStatus,
              ...(typeof item.can_cancel === 'boolean' ? { can_cancel: false } : {}),
            }
          }
          return item
        })

        setNowMs(Date.now())
        setState({ status: 'loaded', bookings: reconciledBookings })
      } catch {
        if (!isCurrentRequest()) {
          return
        }
        setState((prev) =>
          reloadRequest.silent && prev.status === 'loaded'
            ? prev
            : {
                status: 'error',
                message: 'Unable to reach the bookings service. Check your connection and try again.',
              },
        )
      }
    }

    void fetchMyBookings()

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onUnauthorized, reloadRequest])

  // Single next-boundary timer moves confirmed bookings to Past and disables cancellation right at start time.
  useEffect(() => {
    if (state.status !== 'loaded') {
      return
    }

    const currentNow = Date.now()
    const nextBoundaryMs = getNextStartBoundaryMs(state.bookings, currentNow)
    if (nextBoundaryMs === null) {
      return
    }

    const delayMs = Math.max(1, Math.min(nextBoundaryMs - currentNow, MAX_TIMEOUT_MS))
    const timerId = window.setTimeout(() => {
      setNowMs(Date.now())
      setBoundaryTick((prev) => prev + 1)
    }, delayMs)

    return () => {
      window.clearTimeout(timerId)
    }
  }, [state, nowMs, boundaryTick])

  useEffect(() => {
    if (typeof document === 'undefined') {
      return
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now())
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  function handleRetry() {
    setActionAlert(null)
    setReloadRequest((prev) => ({ attempt: prev.attempt + 1, silent: false }))
  }

  function refreshBookingsSilently() {
    setReloadRequest((prev) => ({ attempt: prev.attempt + 1, silent: true }))
  }

  function getBlockedIdSet(): Set<number> {
    return new Set(
      Object.keys(ineligibleReasons)
        .map((key) => Number(key))
        .filter((id) => Number.isSafeInteger(id)),
    )
  }

  function handleRequestCancel(booking: CustomerBookingRecord, triggerElement: HTMLButtonElement) {
    if (cancelInFlightRef.current) {
      return
    }

    const currentNow = Date.now()
    setNowMs(currentNow)
    if (!isBookingCancellable(booking, currentNow, getBlockedIdSet())) {
      const reason = 'Event has already started'
      setIneligibleReasons((prev) => ({ ...prev, [booking.id]: reason }))
      setActionAlert(reason)
      refreshBookingsSilently()
      return
    }

    cancelTriggerRef.current = triggerElement
    setDialogError(null)
    setActionAlert(null)
    setDialogBooking(booking)
  }

  function handleKeepBooking() {
    if (cancelInFlightRef.current) {
      return
    }
    setDialogBooking(null)
    setDialogError(null)
    const trigger = cancelTriggerRef.current
    cancelTriggerRef.current = null
    queueMicrotask(() => {
      trigger?.focus()
    })
  }

  function updateBookingStatusLocally(bookingId: number, nextStatus: string) {
    setState((prev) => {
      if (prev.status !== 'loaded') {
        return prev
      }
      return {
        status: 'loaded',
        bookings: prev.bookings.map((item) =>
          item.id === bookingId
            ? {
                ...item,
                status: nextStatus,
                ...(typeof item.can_cancel === 'boolean' ? { can_cancel: false } : {}),
              }
            : item,
        ),
      }
    })
  }

  async function handleConfirmCancellation() {
    if (dialogBooking === null || cancelInFlightRef.current) {
      return
    }

    const targetBooking = dialogBooking
    const submitNowMs = Date.now()
    setNowMs(submitNowMs)

    if (!isBookingCancellable(targetBooking, submitNowMs, getBlockedIdSet())) {
      const reason = 'Event has already started'
      setDialogBooking(null)
      cancelTriggerRef.current = null
      setIneligibleReasons((prev) => ({ ...prev, [targetBooking.id]: reason }))
      setActionAlert(reason)
      refreshBookingsSilently()
      queueMicrotask(() => {
        actionAlertRef.current?.focus()
      })
      return
    }

    const cancelEpoch = sessionEpochRef.current
    cancelInFlightRef.current = true
    setIsCancelling(true)
    setDialogError(null)

    try {
      const response = await fetch(`/api/bookings/${targetBooking.id}/cancel`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      })

      if (!isMountedRef.current || sessionEpochRef.current !== cancelEpoch) {
        return
      }

      if (response.status === 401) {
        setDialogBooking(null)
        onUnauthorized()
        return
      }

      let payload: CancelApiResponse | null = null
      try {
        payload = (await response.json()) as CancelApiResponse
      } catch {
        payload = null
      }

      if (!isMountedRef.current || sessionEpochRef.current !== cancelEpoch) {
        return
      }

      if (response.status === 409 || response.status === 404) {
        const detail =
          typeof payload?.detail === 'string' && payload.detail.trim().length > 0
            ? payload.detail
            : 'This booking can no longer be cancelled.'

        setDialogBooking(null)
        cancelTriggerRef.current = null
        setActionAlert(detail)

        if (/already cancelled/i.test(detail)) {
          confirmedCancellationsRef.current.set(targetBooking.id, 'cancelled')
          updateBookingStatusLocally(targetBooking.id, 'cancelled')
        } else {
          setIneligibleReasons((prev) => ({ ...prev, [targetBooking.id]: detail }))
        }

        refreshBookingsSilently()
        queueMicrotask(() => {
          actionAlertRef.current?.focus()
        })
        return
      }

      if (!response.ok) {
        setDialogError('Unable to cancel this booking right now. Please try again.')
        return
      }

      const nextStatus =
        typeof payload?.status === 'string' && payload.status.trim().length > 0
          ? payload.status
          : 'cancelled'

      confirmedCancellationsRef.current.set(targetBooking.id, nextStatus)
      setDialogBooking(null)
      cancelTriggerRef.current = null
      updateBookingStatusLocally(targetBooking.id, nextStatus)
      setActionAlert(null)
      setFeedbackNotice('Booking cancelled. Released seats are now available for upcoming events.')
      refreshBookingsSilently()
      queueMicrotask(() => {
        feedbackRef.current?.focus()
      })
    } catch {
      if (!isMountedRef.current || sessionEpochRef.current !== cancelEpoch) {
        return
      }
      setDialogError('Unable to reach the cancellation service. Check your connection and try again.')
    } finally {
      cancelInFlightRef.current = false
      if (isMountedRef.current && sessionEpochRef.current === cancelEpoch) {
        setIsCancelling(false)
      }
    }
  }

  const blockedIds = getBlockedIdSet()
  const loadedBookings = state.status === 'loaded' ? state.bookings : []
  const filterCounts = getTicketFilterCounts(loadedBookings, nowMs)
  const filteredBookings =
    state.status === 'loaded' ? filterBookings(loadedBookings, activeFilter, nowMs) : []
  const emptyFilterCopy = getEmptyFilterCopy(activeFilter)

  return (
    <section
      aria-labelledby="my-bookings-heading"
      className="dashboard-reveal w-full space-y-6 pt-2"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#22D3EE]">Digital Ticket Wallet</p>
          <h2
            id="my-bookings-heading"
            className="mt-1 text-2xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-3xl"
          >
            My Bookings
          </h2>
          <p className="mt-1 text-sm text-[#A3ADC2]">
            View and manage your confirmed, past, and cancelled event tickets.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToEvents}
          className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14]"
        >
          Back to events
        </button>
      </div>

      {feedbackNotice !== null && (
        <div
          ref={feedbackRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="ticket-stub-reveal flex items-center gap-3 rounded-2xl border border-[#34D399]/35 bg-[#161C30] px-5 py-4 text-sm font-medium text-[#A7F3D0] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#34D399]/15 text-[#34D399]"
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path
                d="M5 13l4 4L19 7"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="success-check-draw"
              />
            </svg>
          </span>
          <span>{feedbackNotice}</span>
        </div>
      )}

      {actionAlert !== null && (
        <div
          ref={actionAlertRef}
          tabIndex={-1}
          role="alert"
          className="rounded-2xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-5 py-4 text-sm text-[#FECDD3] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
        >
          {actionAlert}
        </div>
      )}

      {state.status === 'loading' && (
        <div role="status" aria-live="polite" aria-busy="true" className="space-y-5">
          <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-4 text-center">
            <p className="text-sm font-medium text-[#A78BFA]">Loading your digital tickets…</p>
          </div>
          <div aria-hidden="true" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {[0, 1].map((skeletonIdx) => (
              <div
                key={skeletonIdx}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161C30]"
              >
                <div className="skeleton-shimmer h-36 w-full" />
                <div className="space-y-3 p-5">
                  <div className="skeleton-shimmer h-5 w-2/3 rounded-md" />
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
            className="btn-primary-gradient inline-flex shrink-0 items-center justify-center rounded-xl px-5 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30]"
          >
            Retry
          </button>
        </div>
      )}

      {state.status === 'loaded' && loadedBookings.length === 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#A78BFA]/25 bg-gradient-to-br from-[#6D4AFF]/25 via-[#5341CF]/20 to-[#22D3EE]/20 text-[#A78BFA]">
            <svg
              viewBox="0 0 24 24"
              width="22"
              height="22"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
            >
              <path d="M4 9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1.5a1.5 1.5 0 0 0 0 3V15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1.5a1.5 1.5 0 0 0 0-3V9Z" />
              <path d="M9 12h6" strokeLinecap="round" />
            </svg>
          </div>
          <p className="mt-4 text-lg font-bold text-[#F8FAFC]">You have no bookings yet.</p>
          <p className="mt-1.5 text-sm text-[#A3ADC2]">
            Discover upcoming live shows and reserve digital tickets in moments.
          </p>
          <button
            type="button"
            onClick={onBackToEvents}
            className="btn-primary-gradient mt-6 inline-flex items-center justify-center rounded-xl px-6 py-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30]"
          >
            Explore Events
          </button>
        </div>
      )}

      {state.status === 'loaded' && loadedBookings.length > 0 && (
        <>
          <div
            role="group"
            aria-label="Filter bookings"
            className="flex flex-wrap items-center gap-2.5"
          >
            {FILTER_OPTIONS.map((option) => {
              const isSelected = activeFilter === option.key
              const count = filterCounts[option.key]
              return (
                <button
                  key={option.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setActiveFilter(option.key)}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14] ${
                    isSelected
                      ? 'btn-primary-gradient ring-1 ring-[#A78BFA]/55'
                      : 'border border-white/[0.08] bg-[#161C30] text-[#A3ADC2] hover:border-[#A78BFA]/35 hover:bg-[#1C2440] hover:text-[#F8FAFC]'
                  }`}
                >
                  <span>{option.label}</span>
                  <span
                    className={`inline-flex min-w-[1.4rem] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-[#101525] text-[#A78BFA]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          {filteredBookings.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-10 text-center">
              <p className="text-base font-bold text-[#F8FAFC]">{emptyFilterCopy.title}</p>
              <p className="mt-1.5 text-sm text-[#A3ADC2]">{emptyFilterCopy.detail}</p>
            </div>
          ) : (
            <ul
              className={
                filteredBookings.length === 1
                  ? 'grid max-w-2xl grid-cols-1 gap-6'
                  : 'grid grid-cols-1 gap-6 lg:grid-cols-2'
              }
            >
              {filteredBookings.map((booking, index) => (
                <BookingTicketCard
                  key={booking.id}
                  booking={booking}
                  cardIndex={index}
                  presentation={classifyBooking(booking, nowMs)}
                  canCancel={isBookingCancellable(booking, nowMs, blockedIds)}
                  ineligibleReason={ineligibleReasons[booking.id] ?? null}
                  onRequestCancel={handleRequestCancel}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {dialogBooking !== null && (
        <CancelBookingDialog
          booking={dialogBooking}
          isCancelling={isCancelling}
          errorMessage={dialogError}
          onKeepBooking={handleKeepBooking}
          onConfirmCancellation={() => {
            void handleConfirmCancellation()
          }}
        />
      )}
    </section>
  )
}
