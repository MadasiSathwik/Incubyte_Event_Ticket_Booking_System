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
    ? 'border-[#FB7185]/35 bg-[#FB7185]/15 text-[#FECDD3]'
    : isConfirmed
      ? 'border-[#34D399]/35 bg-[#34D399]/15 text-[#A7F3D0]'
      : 'border-slate-600/50 bg-[#1C2440] text-[#A3ADC2]'

  const dotClass = isCancelled
    ? 'bg-[#FB7185]'
    : isConfirmed
      ? 'bg-[#34D399]'
      : 'bg-[#94A3B8]'

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${badgeClass}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
      {status}
    </span>
  )
}

function AdminBookingsTable({ bookings }: { bookings: AdminBookingRecord[] }) {
  return (
    <div className="dashboard-reveal overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#161C30] shadow-[0_18px_48px_-22px_rgba(8,11,20,0.9)]">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="border-b border-white/[0.08] bg-[#101525] text-xs font-semibold text-[#A3ADC2]">
          <tr>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Booking ID
            </th>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Customer
            </th>
            <th scope="col" className="px-3.5 py-3.5 xl:px-4">
              Event & Venue
            </th>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Event Date
            </th>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Tickets
            </th>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Total
            </th>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Booked On
            </th>
            <th scope="col" className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {bookings.map((booking) => {
            const isCancelled = booking.status.trim().toLowerCase() === 'cancelled'

            return (
              <tr
                key={booking.id}
                className={`transition-colors duration-150 hover:bg-[#1C2440]/60 motion-reduce:transition-none ${
                  isCancelled ? 'bg-[#101525]/55 text-[#94A3B8]' : 'text-[#F8FAFC]'
                }`}
              >
                <td className="px-3.5 py-3.5 font-mono font-bold whitespace-nowrap tabular-nums text-[#F8FAFC] xl:px-4">
                  #{booking.id}
                </td>
                <td className="min-w-[12.5rem] max-w-[18rem] px-3.5 py-3.5 whitespace-normal [overflow-wrap:break-word] text-[#A3ADC2] xl:px-4">
                  {booking.customer_email}
                </td>
                <td className="px-3.5 py-3.5 xl:px-4">
                  <div className="min-w-[10.5rem] space-y-0.5">
                    <span className="block font-mono text-xs font-semibold text-[#A78BFA]">
                      {booking.event_code}
                    </span>
                    <span className="block font-semibold text-[#F8FAFC]">{booking.event_name}</span>
                    <span className="block text-xs text-[#94A3B8]">{booking.venue}</span>
                  </div>
                </td>
                <td className="px-3.5 py-3.5 text-[#A3ADC2] xl:px-4">
                  <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
                </td>
                <td className="px-3.5 py-3.5 whitespace-nowrap tabular-nums text-[#F8FAFC] xl:px-4">
                  {formatTicketCount(booking.tickets)}
                </td>
                <td
                  className={`px-3.5 py-3.5 font-semibold whitespace-nowrap tabular-nums xl:px-4 ${
                    isCancelled ? 'text-[#94A3B8] line-through' : 'text-[#22D3EE]'
                  }`}
                >
                  {formatAdminTotalAmount(booking.total_price)}
                </td>
                <td className="px-3.5 py-3.5 text-[#A3ADC2] xl:px-4">
                  <time dateTime={booking.booked_at}>{formatLocalDateTime(booking.booked_at)}</time>
                </td>
                <td className="px-3.5 py-3.5 whitespace-nowrap xl:px-4">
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
                ? 'border-white/[0.06] bg-[#101525] opacity-90'
                : 'border-white/[0.08] bg-[#161C30] shadow-[0_18px_48px_-22px_rgba(8,11,20,0.9)]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-3.5">
              <div className="min-w-0">
                <p className="font-mono text-sm font-bold text-[#A78BFA]">#{booking.id}</p>
                <p className="mt-0.5 text-sm font-medium [overflow-wrap:break-word] text-[#A3ADC2]">
                  {booking.customer_email}
                </p>
              </div>
              <BookingStatusBadge status={booking.status} />
            </div>

            <div className="mt-3.5">
              <p className="font-mono text-xs font-semibold text-[#A78BFA]">
                {booking.event_code}
              </p>
              <h3 className="mt-1 break-words text-lg font-bold tracking-tight text-[#F8FAFC]">
                {booking.event_name}
              </h3>
            </div>

            <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-3.5 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Venue</dt>
                <dd className="mt-1 break-words font-medium text-[#F8FAFC]">{booking.venue}</dd>
              </div>

              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Event date</dt>
                <dd className="mt-1 font-medium text-[#F8FAFC]">
                  <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Tickets</dt>
                <dd className="mt-1 font-medium text-[#F8FAFC]">
                  {formatTicketCount(booking.tickets)}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Total amount</dt>
                <dd
                  className={`mt-1 font-semibold tabular-nums ${
                    isCancelled ? 'text-[#94A3B8] line-through' : 'text-[#22D3EE]'
                  }`}
                >
                  {formatAdminTotalAmount(booking.total_price)}
                </dd>
              </div>

              <div className="min-w-0 sm:col-span-2">
                <dt className="text-xs font-medium text-[#94A3B8]">Booked on</dt>
                <dd className="mt-1 font-medium text-[#A3ADC2]">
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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <p className="text-xs font-semibold text-[#22D3EE]">Admin Ledger</p>
          <h2
            id="admin-bookings-heading"
            className="mt-1 text-2xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-3xl"
          >
            All Bookings
          </h2>
          <p className="mt-1 text-sm text-[#A3ADC2]">
            Read-only record of confirmed and cancelled customer bookings.
          </p>
        </div>

        {state.status === 'loaded' && (
          <p className="text-xs font-semibold text-[#A78BFA]">
            {state.bookings.length} {state.bookings.length === 1 ? 'booking' : 'bookings'}
          </p>
        )}
      </div>

      {state.status === 'loading' && (
        <div role="status" aria-live="polite" aria-busy="true" className="space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-4 text-center">
            <p className="text-sm font-medium text-[#A78BFA]">Loading customer bookings…</p>
          </div>
          <div
            aria-hidden="true"
            className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#161C30] p-5"
          >
            <div className="skeleton-shimmer h-8 w-full rounded-lg" />
            <div className="skeleton-shimmer h-8 w-full rounded-lg" />
            <div className="skeleton-shimmer h-8 w-3/4 rounded-lg" />
          </div>
        </div>
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-6 py-5 sm:flex-row sm:items-center"
        >
          <p className="text-sm text-[#FECDD3]">{state.message}</p>
          {state.retryable && (
            <button
              type="button"
              onClick={handleRetry}
              className="btn-primary-gradient inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30]"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {state.status === 'loaded' && state.bookings.length === 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-10 text-center">
          <p className="text-base font-semibold text-[#F8FAFC]">No bookings yet.</p>
          <p className="mt-1 text-sm text-[#A3ADC2]">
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

