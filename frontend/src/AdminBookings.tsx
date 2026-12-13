import { useEffect, useRef, useState } from 'react'
import { formatDecimalPrice, formatIndianDecimalPrice, formatLocalDateTime } from './formatting'

export interface AdminBookingRecord {
  id: number
  customer_email: string
  event_id: number
  event_code: string
  event_name: string
  venue: string
  starts_at: string
  tickets: number
  total_price: string | number
  booked_at: string
  status: string
}

interface AdminBookingsProps {
  accessToken: string
  onUnauthorized: () => void
}

type AdminBookingsLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; bookings: AdminBookingRecord[] }
  | { status: 'error'; message: string; retryable: boolean }

function isAdminBookingRecord(value: unknown): value is AdminBookingRecord {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'number' &&
    typeof candidate.customer_email === 'string' &&
    typeof candidate.event_id === 'number' &&
    typeof candidate.event_code === 'string' &&
    typeof candidate.event_name === 'string' &&
    typeof candidate.venue === 'string' &&
    typeof candidate.starts_at === 'string' &&
    typeof candidate.tickets === 'number' &&
    (typeof candidate.total_price === 'string' || typeof candidate.total_price === 'number') &&
    typeof candidate.booked_at === 'string' &&
    typeof candidate.status === 'string'
  )
}

function getIsDesktopViewport(): boolean {
  if (typeof window === 'undefined') {
    return true
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(min-width: 1024px)').matches
  }
  return window.innerWidth >= 1024
}

function useIsDesktopViewport(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(getIsDesktopViewport)

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    if (typeof window.matchMedia === 'function') {
      const mediaQuery = window.matchMedia('(min-width: 1024px)')
      setIsDesktop(mediaQuery.matches)
      const handleChange = (event: MediaQueryListEvent) => {
        setIsDesktop(event.matches)
      }
      mediaQuery.addEventListener('change', handleChange)
      return () => {
        mediaQuery.removeEventListener('change', handleChange)
      }
    }

    const handleResize = () => {
      setIsDesktop(window.innerWidth >= 1024)
    }
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  return isDesktop
}

function formatTicketCount(tickets: number): string {
  return `${tickets} ${tickets === 1 ? 'ticket' : 'tickets'}`
}

function formatAdminTotalAmount(totalPrice: string | number): string {
  const normalized = formatDecimalPrice(totalPrice)
  return `₹${formatIndianDecimalPrice(normalized)}`
}

function BookingStatusBadge({ status }: { status: string }) {
  const normalized = status.trim().toLowerCase()
  const isCancelled = normalized === 'cancelled'
  const isConfirmed = normalized === 'confirmed'

  const badgeClass = isCancelled
    ? 'border-rose-500/40 bg-rose-950/55 text-rose-200'
    : isConfirmed
      ? 'border-emerald-500/35 bg-emerald-950/45 text-emerald-200'
      : 'border-stone-500/40 bg-stone-800/70 text-stone-200'

  const dotClass = isCancelled
    ? 'bg-rose-400'
    : isConfirmed
      ? 'bg-emerald-400'
      : 'bg-stone-400'

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide capitalize ${badgeClass}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
      {status}
    </span>
  )
}

function AdminBookingsTable({ bookings }: { bookings: AdminBookingRecord[] }) {
  return (
    <div className="dashboard-reveal overflow-x-auto rounded-2xl border border-amber-500/20 bg-[#12100e] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)]">
      <table className="min-w-full border-collapse text-left text-sm">
        <thead className="border-b border-amber-500/20 bg-[#0d0b09] text-[11px] font-semibold tracking-[0.16em] text-amber-300/85 uppercase">
          <tr>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Booking ID
            </th>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Customer
            </th>
            <th scope="col" className="px-4 py-3.5">
              Event & Venue
            </th>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Event Date
            </th>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Tickets
            </th>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Total
            </th>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Booked On
            </th>
            <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-amber-500/15">
          {bookings.map((booking) => {
            const isCancelled = booking.status.trim().toLowerCase() === 'cancelled'

            return (
              <tr
                key={booking.id}
                className={`transition-colors duration-150 hover:bg-amber-400/[0.04] motion-reduce:transition-none ${
                  isCancelled ? 'bg-[#100e0c] text-stone-400' : 'text-stone-100'
                }`}
              >
                <td className="px-4 py-3.5 font-mono font-bold whitespace-nowrap tabular-nums text-[#faf7f2]">
                  #{booking.id}
                </td>
                <td className="max-w-[13rem] px-4 py-3.5 break-all text-stone-200">
                  {booking.customer_email}
                </td>
                <td className="px-4 py-3.5">
                  <div className="min-w-[12rem] space-y-0.5">
                    <span className="block font-mono text-[11px] font-semibold tracking-wide text-amber-300/90 uppercase">
                      {booking.event_code}
                    </span>
                    <span className="block font-semibold text-[#faf7f2]">{booking.event_name}</span>
                    <span className="block text-xs text-stone-400">{booking.venue}</span>
                  </div>
                </td>
                <td className="px-4 py-3.5 text-stone-200">
                  <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap tabular-nums text-stone-200">
                  {formatTicketCount(booking.tickets)}
                </td>
                <td
                  className={`px-4 py-3.5 font-semibold whitespace-nowrap tabular-nums ${
                    isCancelled ? 'text-stone-400 line-through' : 'text-amber-300'
                  }`}
                >
                  {formatAdminTotalAmount(booking.total_price)}
                </td>
                <td className="px-4 py-3.5 text-stone-300">
                  <time dateTime={booking.booked_at}>{formatLocalDateTime(booking.booked_at)}</time>
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap">
                  <BookingStatusBadge status={booking.status} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function AdminBookingsMobileList({ bookings }: { bookings: AdminBookingRecord[] }) {
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {bookings.map((booking) => {
        const isCancelled = booking.status.trim().toLowerCase() === 'cancelled'

        return (
          <li
            key={booking.id}
            className={`booking-ticket-reveal relative overflow-hidden rounded-2xl border p-5 ${
              isCancelled
                ? 'border-stone-700/70 bg-[#100e0c] opacity-90'
                : 'border-amber-500/25 bg-[#12100e] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-500/15 pb-3.5">
              <div className="min-w-0">
                <p className="font-mono text-sm font-bold text-amber-300">#{booking.id}</p>
                <p className="mt-0.5 text-sm font-medium break-all text-stone-200">
                  {booking.customer_email}
                </p>
              </div>
              <BookingStatusBadge status={booking.status} />
            </div>

            <div className="mt-3.5">
              <p className="font-mono text-xs font-semibold tracking-[0.16em] text-amber-300/90 uppercase">
                {booking.event_code}
              </p>
              <h3 className="mt-1 text-lg font-extrabold tracking-tight text-[#faf7f2]">
                {booking.event_name}
              </h3>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-amber-500/15 pt-3.5 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Venue
                </dt>
                <dd className="mt-1 font-medium text-stone-100">{booking.venue}</dd>
              </div>

              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Event date
                </dt>
                <dd className="mt-1 font-medium text-stone-100">
                  <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Tickets
                </dt>
                <dd className="mt-1 font-medium text-stone-100">
                  {formatTicketCount(booking.tickets)}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Total amount
                </dt>
                <dd
                  className={`mt-1 font-semibold tabular-nums ${
                    isCancelled ? 'text-stone-400 line-through' : 'text-amber-300'
                  }`}
                >
                  {formatAdminTotalAmount(booking.total_price)}
                </dd>
              </div>

              <div className="min-w-0 sm:col-span-2">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Booked on
                </dt>
                <dd className="mt-1 font-medium text-stone-300">
                  <time dateTime={booking.booked_at}>{formatLocalDateTime(booking.booked_at)}</time>
                </dd>
              </div>
            </dl>
          </li>
        )
      })}
    </ul>
  )
}

export default function AdminBookings({ accessToken, onUnauthorized }: AdminBookingsProps) {
  const [state, setState] = useState<AdminBookingsLoadState>({ status: 'loading' })
  const [retryAttempt, setRetryAttempt] = useState(0)
  const latestRequestIdRef = useRef(0)
  const isDesktop = useIsDesktopViewport()

  useEffect(() => {
    const controller = new AbortController()
    const requestId = latestRequestIdRef.current + 1
    latestRequestIdRef.current = requestId
    let active = true

    const isCurrentRequest = () =>
      active && !controller.signal.aborted && latestRequestIdRef.current === requestId

    async function fetchAdminBookings() {
      setState({ status: 'loading' })

      try {
        const response = await fetch('/api/admin/bookings', {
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

        if (response.status === 403) {
          setState({
            status: 'error',
            message: 'Admin access required. Only administrators can view all customer bookings.',
            retryable: false,
          })
          return
        }

        if (!response.ok) {
          setState({
            status: 'error',
            message: 'Unable to load customer bookings. Please try again.',
            retryable: true,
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

        if (!Array.isArray(payload) || !payload.every(isAdminBookingRecord)) {
          setState({
            status: 'error',
            message: 'Received an unexpected bookings response. Please try again.',
            retryable: true,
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
          message: 'Unable to reach the admin bookings service. Check your connection and try again.',
          retryable: true,
        })
      }
    }

    void fetchAdminBookings()

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, onUnauthorized, retryAttempt])

  function handleRetry() {
    setRetryAttempt((prev) => prev + 1)
  }

  return (
    <section
      aria-labelledby="admin-bookings-heading"
      className="dashboard-reveal w-full space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-amber-500/20 pb-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
            Admin Ledger
          </p>
          <h2
            id="admin-bookings-heading"
            className="mt-1.5 text-2xl font-black tracking-[-0.03em] text-[#faf7f2] uppercase sm:text-3xl"
          >
            All Bookings
          </h2>
          <p className="mt-1.5 text-sm text-stone-300">
            Read-only record of confirmed and cancelled customer bookings.
          </p>
        </div>

        {state.status === 'loaded' && (
          <p className="text-xs font-medium tracking-wide text-stone-400 uppercase">
            {state.bookings.length} {state.bookings.length === 1 ? 'booking' : 'bookings'}
          </p>
        )}
      </div>

      {state.status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center"
        >
          <p className="text-sm font-medium text-amber-200">Loading customer bookings…</p>
        </div>
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-rose-500/40 bg-rose-950/35 px-6 py-5 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-rose-200">{state.message}</p>
          {state.retryable && (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex shrink-0 items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e]"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {state.status === 'loaded' && state.bookings.length === 0 && (
        <div className="rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-10 text-center">
          <p className="text-base font-medium text-stone-300">No bookings yet.</p>
          <p className="mt-1 text-sm text-stone-400">
            Customer ticket purchases and cancellations will appear here as they happen.
          </p>
        </div>
      )}

      {state.status === 'loaded' &&
        state.bookings.length > 0 &&
        (isDesktop ? (
          <AdminBookingsTable bookings={state.bookings} />
        ) : (
          <AdminBookingsMobileList bookings={state.bookings} />
        ))}
    </section>
  )
}

