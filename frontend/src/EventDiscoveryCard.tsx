import { useState } from 'react'
import { getCustomerEventAvailability } from './eventAvailability'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'
import { formatIndianDecimalPrice, formatLocalDateTime } from './formatting'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

interface EventDiscoveryCardProps {
  event: UpcomingEvent
  nowMs?: number
  bookingError: string | null
  isAnyBookingPending: boolean
  onBookNow: (event: UpcomingEvent, triggerElement: HTMLElement | null) => void
}

function formatCardDateBadge(isoDateTime: string): string | null {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(parsed)
}

function formatSeatsLabel(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} left`
}

/**
 * Poster-first event discovery card displaying vibrant category photography,
 * floating date badge, location, seat availability, INR pricing, and Book Now CTA.
 */
export default function EventDiscoveryCard({
  event,
  nowMs = Date.now(),
  bookingError,
  isAnyBookingPending,
  onBookNow,
}: EventDiscoveryCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const preferredSrc = resolveEventArtwork(event.category, {
    eventCode: event.event_code,
    eventName: event.name,
    eventId: event.id,
  })
  const imageSrc = failedSrc === preferredSrc ? FALLBACK_EVENT_ARTWORK : preferredSrc

  const dateBadge = formatCardDateBadge(event.starts_at)
  const availability = getCustomerEventAvailability(event, nowMs)
  const isActionDisabled = !availability.canBook || isAnyBookingPending
  const actionLabel = availability.isStarted
    ? 'Booking Closed'
    : availability.isScheduled
      ? 'Not Open Yet'
      : availability.isSoldOut
        ? 'Sold Out'
        : 'Book Now'

  return (
    <li className="event-card-reveal flex min-w-0">
      <article className="group flex w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[#14111f] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.85)] transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-amber-400/45">
        <div>
          <div className="relative h-52 overflow-hidden bg-[#09080f] sm:h-56">
            <img
              src={imageSrc}
              alt=""
              onError={() => setFailedSrc(preferredSrc)}
              className="discovery-card-image h-full w-full object-cover object-[50%_20%]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#14111f] to-transparent"
            />

            <div className="absolute inset-x-3.5 top-3.5 flex items-center justify-between gap-2">
              {dateBadge !== null ? (
                <span className="inline-flex items-center rounded-lg bg-[#09080f]/80 px-2.5 py-1 text-xs font-bold tracking-wide text-amber-200 uppercase backdrop-blur-xs">
                  {dateBadge}
                </span>
              ) : (
                <span />
              )}
              <span className="inline-flex items-center rounded-full bg-fuchsia-600/80 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white capitalize backdrop-blur-xs">
                {event.category}
              </span>
            </div>
          </div>

          <div className="space-y-3 px-4 pt-3.5 pb-4 sm:px-5">
            <h3 className="min-w-0 break-words text-xl leading-snug font-extrabold tracking-[-0.02em] text-white">
              {event.name}
            </h3>

            <dl className="space-y-2 text-sm text-zinc-300">
              <div className="flex items-center gap-2">
                <dt className="sr-only">Venue</dt>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="shrink-0 text-amber-300">
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
                <dd className="min-w-0 truncate font-medium text-zinc-100">{event.venue}</dd>
              </div>

              <div className="flex items-center gap-2">
                <dt className="sr-only">Starts</dt>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="shrink-0 text-fuchsia-300">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
                <dd className="min-w-0 truncate text-zinc-300">
                  <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
                </dd>
              </div>
            </dl>

            {availability.isLimited && (
              <p className="inline-flex items-center rounded-full border border-amber-300/40 bg-amber-400/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-amber-200 uppercase">
                Limited availability
              </p>
            )}

            {availability.isScheduled && !availability.isStarted && (
              <div className="space-y-1.5 rounded-xl border border-violet-400/30 bg-violet-950/35 px-3 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full bg-violet-500/80 px-2.5 py-0.5 text-[10px] font-bold tracking-[0.14em] text-white uppercase">
                    Coming Soon
                  </span>
                  {availability.countdownLabel !== null && (
                    <span className="font-mono text-xs font-bold text-amber-300">
                      <span className="sr-only">Opens in </span>
                      {availability.countdownLabel}{' '}
                    </span>
                  )}
                </div>
                {availability.formattedReleaseDateTime !== null && (
                  <p className="text-zinc-200">
                    Tickets open{' '}
                    <time
                      dateTime={availability.bookingOpensAt ?? undefined}
                      className="font-semibold text-amber-200"
                    >
                      {availability.formattedReleaseDateTime}
                    </time>
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3 px-4 pb-4 sm:px-5 sm:pb-5">
          {bookingError !== null && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/45 px-3 py-2 text-xs text-rose-200"
            >
              {bookingError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3.5">
            <div>
              {availability.isFree ? (
                <p className="text-base font-black text-amber-300">Free admission</p>
              ) : (
                <p className="inline-flex items-baseline gap-0.5 text-lg font-black text-amber-300 tabular-nums">
                  <span className="sr-only">INR </span>
                  <span aria-hidden="true">₹</span>
                  <span>{formatIndianDecimalPrice(event.ticket_price)}</span>
                </p>
              )}
              <p className="text-xs font-medium text-zinc-400">
                {availability.isStarted
                  ? 'Event started'
                  : availability.isScheduled
                    ? 'Sales not open yet'
                    : availability.isSoldOut
                      ? 'Sold out'
                      : formatSeatsLabel(event.seats_available)}
              </p>
            </div>

            <button
              type="button"
              disabled={isActionDisabled}
              onClick={(clickEvent) => onBookNow(event, clickEvent.currentTarget)}
              className="inline-flex shrink-0 items-center justify-center rounded-full bg-amber-400 px-4 py-2 text-xs font-bold tracking-wider text-[#09080f] uppercase transition-[background-color,transform] duration-150 hover:bg-amber-300 active:translate-y-px active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#14111f] disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-300"
            >
              {actionLabel}
            </button>
          </div>
        </div>
      </article>
    </li>
  )
}
