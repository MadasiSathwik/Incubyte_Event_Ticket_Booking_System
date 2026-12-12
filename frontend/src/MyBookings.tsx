import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from 'react'
import { formatDecimalPrice, formatLocalDateTime } from './formatting'

export interface BookingRecord {
  id: number
  event_id: number
  tickets: number
  total_price: string | number
  booked_at: string
  status: string
}

interface MyBookingsProps {
  accessToken: string
  onUnauthorized: () => void
  onBackToEvents: () => void
}

type BookingsLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; bookings: BookingRecord[] }
  | { status: 'error'; message: string }

interface CancelApiResponse {
  id?: unknown
  status?: unknown
  detail?: unknown
}

function isBookingRecord(value: unknown): value is BookingRecord {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'number' &&
    typeof candidate.event_id === 'number' &&
    typeof candidate.tickets === 'number' &&
    (typeof candidate.total_price === 'string' || typeof candidate.total_price === 'number') &&
    typeof candidate.booked_at === 'string' &&
    typeof candidate.status === 'string'
  )
}

interface BookingTicketCardProps {
  booking: BookingRecord
  isIneligible: boolean
  ineligibleReason: string | null
  onRequestCancel: (booking: BookingRecord, triggerElement: HTMLButtonElement) => void
}

function BookingTicketCard({
  booking,
  isIneligible,
  ineligibleReason,
  onRequestCancel,
}: BookingTicketCardProps) {
  const normalizedStatus = booking.status.trim().toLowerCase()
  const isCancelled = normalizedStatus === 'cancelled'
  const isConfirmed = normalizedStatus === 'confirmed'
  const canCancel = isConfirmed && !isIneligible

  const cardSurfaceClass = isCancelled
    ? 'border-stone-700/70 bg-[#100e0c] opacity-85'
    : 'border-amber-500/30 bg-[#12100e] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)]'

  const statusBadgeClass = isCancelled
    ? 'border-rose-500/40 bg-rose-950/55 text-rose-200'
    : isConfirmed
      ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
      : 'border-stone-500/40 bg-stone-800/70 text-stone-200'

  const statusDotClass = isCancelled
    ? 'bg-rose-400'
    : isConfirmed
      ? 'bg-amber-300'
      : 'bg-stone-400'

  return (
    <li
      className={`booking-ticket-reveal relative flex min-w-0 flex-col overflow-hidden rounded-2xl border ${cardSurfaceClass}`}
    >
      {!isCancelled && (
        <div
          aria-hidden="true"
          className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-65"
        />
      )}

      {/* Ticket Header Stub */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-[0.22em] text-amber-300/80 uppercase">
            Digital Admission Ticket{' '}
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-black tracking-tight ${
              isCancelled ? 'text-stone-400 line-through decoration-stone-500/70' : 'text-[#faf7f2]'
            }`}
          >
            #{booking.id}{' '}
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold tracking-wide capitalize ${statusBadgeClass}`}
        >
          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
          {booking.status}
        </span>
      </div>

      {/* Perforated Seam with Ticket Notches */}
      <div aria-hidden="true" className="relative z-10 flex items-center">
        <span
          className={`-ml-2.5 h-5 w-5 shrink-0 rounded-full border bg-[#090807] ${
            isCancelled ? 'border-stone-700/70' : 'border-amber-500/30'
          }`}
        />
        <div
          className={`w-full border-t-2 border-dashed ${
            isCancelled ? 'border-stone-700/70' : 'border-amber-500/30'
          }`}
        />
        <span
          className={`-mr-2.5 h-5 w-5 shrink-0 rounded-full border bg-[#090807] ${
            isCancelled ? 'border-stone-700/70' : 'border-amber-500/30'
          }`}
        />
      </div>

      {/* Ticket Details */}
      <dl className="relative z-10 grid grid-cols-1 gap-4 px-5 pt-4 pb-5 text-sm sm:grid-cols-2 sm:px-6 sm:pb-6">
        <div className="min-w-0">
          <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
            Event ID
          </dt>
          <dd className="mt-1 font-mono font-semibold text-stone-100">#{booking.event_id}</dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
            Tickets
          </dt>
          <dd className="mt-1 font-medium text-stone-100">
            {booking.tickets} {booking.tickets === 1 ? 'ticket' : 'tickets'}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
            Total price
          </dt>
          <dd
            className={`mt-1 font-semibold ${
              isCancelled ? 'text-stone-400 line-through' : 'text-amber-300'
            }`}
          >
            {formatDecimalPrice(booking.total_price)}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
            Booked on
          </dt>
          <dd className="mt-1 font-medium text-stone-100">
            <time dateTime={booking.booked_at}>{formatLocalDateTime(booking.booked_at)}</time>
          </dd>
        </div>
      </dl>

      {(canCancel || ineligibleReason !== null) && (
        <div className="relative z-10 border-t border-amber-500/15 px-5 py-4 sm:px-6">
          {canCancel ? (
            <button
              type="button"
              onClick={(event) => onRequestCancel(booking, event.currentTarget)}
              className="inline-flex w-full items-center justify-center rounded-lg border border-rose-500/45 bg-rose-950/30 px-4 py-2 text-xs font-semibold tracking-wide text-rose-200 uppercase transition-colors duration-150 hover:border-rose-400 hover:bg-rose-900/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] sm:w-auto"
            >
              Cancel booking
            </button>
          ) : (
            <p className="text-xs font-medium text-stone-400">{ineligibleReason}</p>
          )}
        </div>
      )}
    </li>
  )
}

interface CancelBookingDialogProps {
  booking: BookingRecord
  isCancelling: boolean
  errorMessage: string | null
  onKeepBooking: () => void
  onConfirmCancellation: () => void
}

function CancelBookingDialog({
  booking,
  isCancelling,
  errorMessage,
  onKeepBooking,
  onConfirmCancellation,
}: CancelBookingDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const keepButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    keepButtonRef.current?.focus()
  }, [booking.id])

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isCancelling) {
        event.preventDefault()
        onKeepBooking()
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [isCancelling, onKeepBooking])

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || dialogRef.current === null) {
      return
    }

    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )

    if (focusable.length === 0) {
      return
    }

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement

    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      className="cancel-backdrop-reveal fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isCancelling) {
          onKeepBooking()
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-booking-dialog-title"
        aria-describedby="cancel-booking-dialog-description"
        onKeyDown={handleDialogKeyDown}
        className="cancel-dialog-reveal w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#141210] p-6 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)]"
      >
        <p className="text-[11px] font-semibold tracking-[0.22em] text-amber-300 uppercase">
          Confirm Cancellation
        </p>
        <h3
          id="cancel-booking-dialog-title"
          className="mt-1.5 text-xl font-extrabold tracking-tight text-[#faf7f2]"
        >
          Cancel booking #{booking.id}?
        </h3>
        <p
          id="cancel-booking-dialog-description"
          className="mt-2 text-sm leading-relaxed text-stone-300"
        >
          This cancels booking #{booking.id} for {booking.tickets}{' '}
          {booking.tickets === 1 ? 'ticket' : 'tickets'} and releases those seats for other guests.
        </p>

        {errorMessage !== null && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={keepButtonRef}
            type="button"
            disabled={isCancelling}
            onClick={onKeepBooking}
            className="inline-flex items-center justify-center rounded-lg border border-stone-700 bg-transparent px-4 py-2 text-sm font-semibold text-stone-200 transition-colors duration-150 hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Keep booking
          </button>
          <button
            type="button"
            disabled={isCancelling}
            onClick={onConfirmCancellation}
            className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] disabled:cursor-not-allowed disabled:bg-amber-400/55"
          >
            {isCancelling ? 'Cancelling…' : 'Confirm cancellation'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function MyBookings({
  accessToken,
  onUnauthorized,
  onBackToEvents,
}: MyBookingsProps) {
  const [state, setState] = useState<BookingsLoadState>({ status: 'loading' })
  const [reloadRequest, setReloadRequest] = useState({ attempt: 0, silent: false })
  const [dialogBooking, setDialogBooking] = useState<BookingRecord | null>(null)
  const [isCancelling, setIsCancelling] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null)
  const [actionAlert, setActionAlert] = useState<string | null>(null)
  const [ineligibleReasons, setIneligibleReasons] = useState<Record<number, string>>({})

  const latestRequestIdRef = useRef(0)
  const cancelInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const cancelTriggerRef = useRef<HTMLButtonElement | null>(null)
  const feedbackRef = useRef<HTMLDivElement | null>(null)
  const actionAlertRef = useRef<HTMLDivElement | null>(null)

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

    async function fetchMyBookings() {
      if (!reloadRequest.silent) {
        setState({ status: 'loading' })
      }

      try {
        const response = await fetch('/api/bookings/me', {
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
          setState({
            status: 'error',
            message: 'Unable to load your bookings. Please try again.',
          })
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

        if (!Array.isArray(payload) || !payload.every(isBookingRecord)) {
          setState({
            status: 'error',
            message: 'Received an unexpected bookings response. Please try again.',
          })
          return
        }

        setState({ status: 'loaded', bookings: payload })
      } catch {
        if (!isCurrentRequest()) {
          return
        }
        setState({
          status: 'error',
          message: 'Unable to reach the bookings service. Check your connection and try again.',
        })
      }
    }

    void fetchMyBookings()

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onUnauthorized, reloadRequest])

  function handleRetry() {
    setReloadRequest((prev) => ({ attempt: prev.attempt + 1, silent: false }))
  }

  function refreshBookingsSilently() {
    setReloadRequest((prev) => ({ attempt: prev.attempt + 1, silent: true }))
  }

  function handleRequestCancel(booking: BookingRecord, triggerElement: HTMLButtonElement) {
    if (cancelInFlightRef.current) {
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
          item.id === bookingId ? { ...item, status: nextStatus } : item,
        ),
      }
    })
  }

  async function handleConfirmCancellation() {
    if (dialogBooking === null || cancelInFlightRef.current) {
      return
    }

    const targetBooking = dialogBooking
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

      if (!isMountedRef.current) {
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

      if (!isMountedRef.current) {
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

      setDialogBooking(null)
      cancelTriggerRef.current = null
      updateBookingStatusLocally(targetBooking.id, nextStatus)
      setActionAlert(null)
      setFeedbackNotice('Booking cancelled. Released seats are now available for upcoming events.')
      queueMicrotask(() => {
        feedbackRef.current?.focus()
      })
    } catch {
      if (!isMountedRef.current) {
        return
      }
      setDialogError('Unable to reach the cancellation service. Check your connection and try again.')
    } finally {
      cancelInFlightRef.current = false
      if (isMountedRef.current) {
        setIsCancelling(false)
      }
    }
  }

  return (
    <section
      aria-labelledby="my-bookings-heading"
      className="dashboard-reveal w-full space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-amber-500/20 pb-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
            Ticket Wallet
          </p>
          <h2
            id="my-bookings-heading"
            className="mt-1.5 text-2xl font-black tracking-[-0.03em] text-[#faf7f2] uppercase sm:text-3xl"
          >
            My Bookings
          </h2>
        </div>

        <button
          type="button"
          onClick={onBackToEvents}
          className="inline-flex items-center justify-center rounded-lg border border-amber-500/35 bg-transparent px-4 py-2 text-xs font-semibold tracking-wide text-amber-200 uppercase transition-colors duration-150 hover:border-amber-400 hover:bg-amber-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090807]"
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
          className="ticket-stub-reveal rounded-2xl border border-amber-400/45 bg-[#16130f] px-5 py-4 text-sm font-medium text-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          {feedbackNotice}
        </div>
      )}

      {actionAlert !== null && (
        <div
          ref={actionAlertRef}
          tabIndex={-1}
          role="alert"
          className="rounded-2xl border border-rose-500/40 bg-rose-950/35 px-5 py-4 text-sm text-rose-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          {actionAlert}
        </div>
      )}

      {state.status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center"
        >
          <p className="text-sm font-medium text-amber-200">Loading your bookings…</p>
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

      {state.status === 'loaded' && state.bookings.length === 0 && (
        <div className="space-y-4 rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center">
          <p className="text-base font-medium text-stone-300">You have no bookings yet.</p>
          <button
            type="button"
            onClick={onBackToEvents}
            className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e]"
          >
            Browse upcoming events
          </button>
        </div>
      )}

      {state.status === 'loaded' && state.bookings.length > 0 && (
        <ul className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {state.bookings.map((booking) => (
            <BookingTicketCard
              key={booking.id}
              booking={booking}
              isIneligible={booking.id in ineligibleReasons}
              ineligibleReason={ineligibleReasons[booking.id] ?? null}
              onRequestCancel={handleRequestCancel}
            />
          ))}
        </ul>
      )}

      {dialogBooking !== null && (
        <CancelBookingDialog
          booking={dialogBooking}
          isCancelling={isCancelling}
          errorMessage={dialogError}
          onKeepBooking={handleKeepBooking}
          onConfirmCancellation={handleConfirmCancellation}
        />
      )}
    </section>
  )
}
