import { useEffect, useRef, useState } from 'react'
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

function BookingTicketCard({ booking }: { booking: BookingRecord }) {
  const normalizedStatus = booking.status.trim().toLowerCase()
  const isCancelled = normalizedStatus === 'cancelled'
  const isConfirmed = normalizedStatus === 'confirmed'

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
    </li>
  )
}

export default function MyBookings({
  accessToken,
  onUnauthorized,
  onBackToEvents,
}: MyBookingsProps) {
  const [state, setState] = useState<BookingsLoadState>({ status: 'loading' })
  const [reloadAttempt, setReloadAttempt] = useState(0)
  const latestRequestIdRef = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    let active = true

    const isCurrentRequest = () =>
      active && !controller.signal.aborted && latestRequestIdRef.current === requestId

    async function fetchMyBookings() {
      setState({ status: 'loading' })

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
  }, [accessToken, onUnauthorized, reloadAttempt])

  function handleRetry() {
    setReloadAttempt((attempt) => attempt + 1)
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
            <BookingTicketCard key={booking.id} booking={booking} />
          ))}
        </ul>
      )}
    </section>
  )
}
