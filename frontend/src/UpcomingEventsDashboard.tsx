import { useEffect, useState } from 'react'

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

function formatEventStart(startsAt: string): string {
  const parsed = new Date(startsAt)
  if (Number.isNaN(parsed.getTime())) {
    return startsAt
  }

  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(parsed)
}

function formatTicketPrice(ticketPrice: string | number): string {
  if (typeof ticketPrice === 'string') {
    const trimmed = ticketPrice.trim()
    if (/^\d+\.\d{2}$/.test(trimmed)) {
      return trimmed
    }
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed.toFixed(2) : trimmed
  }

  return Number.isFinite(ticketPrice) ? ticketPrice.toFixed(2) : String(ticketPrice)
}

function formatAvailableSeats(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} available`
}

function isUpcomingEvent(value: unknown): value is UpcomingEvent {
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

export default function UpcomingEventsDashboard({
  accessToken,
  onUnauthorized,
}: UpcomingEventsDashboardProps) {
  const [state, setState] = useState<EventsLoadState>({ status: 'loading' })
  const [reloadAttempt, setReloadAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    async function fetchUpcomingEvents() {
      setState({ status: 'loading' })

      try {
        const response = await fetch('/api/events', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: controller.signal,
        })

        if (!active || controller.signal.aborted) {
          return
        }

        if (response.status === 401) {
          onUnauthorized()
          return
        }

        if (!response.ok) {
          setState({
            status: 'error',
            message: 'Unable to load upcoming events. Please try again.',
          })
          return
        }

        let payload: unknown = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }

        if (!active || controller.signal.aborted) {
          return
        }

        if (!Array.isArray(payload) || !payload.every(isUpcomingEvent)) {
          setState({
            status: 'error',
            message: 'Received an unexpected event list response. Please try again.',
          })
          return
        }

        setState({ status: 'loaded', events: payload })
      } catch {
        if (!active || controller.signal.aborted) {
          return
        }
        setState({
          status: 'error',
          message: 'Unable to reach the events service. Check your connection and try again.',
        })
      }
    }

    void fetchUpcomingEvents()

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
          <p className="text-base font-medium text-stone-300">No upcoming events yet.</p>
        </div>
      )}

      {state.status === 'loaded' && state.events.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2">
          {state.events.map((event) => (
            <li
              key={event.id}
              className="event-card-reveal relative flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-amber-500/20 bg-[#12100e] p-5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-6"
            >
              <div
                aria-hidden="true"
                className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-60"
              />

              <div className="relative z-10 min-w-0 space-y-4">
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
                      <time dateTime={event.starts_at}>{formatEventStart(event.starts_at)}</time>
                    </dd>
                  </div>

                  <div className="min-w-0">
                    <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                      Ticket price
                    </dt>
                    <dd className="mt-1 font-semibold text-amber-300">
                      {formatTicketPrice(event.ticket_price)}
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
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

