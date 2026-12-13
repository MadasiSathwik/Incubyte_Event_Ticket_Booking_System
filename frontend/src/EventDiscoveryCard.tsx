import { type CSSProperties, useState } from 'react'
import { getCustomerEventAvailability } from './eventAvailability'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'
import { formatIndianDecimalPrice, formatLocalDateTime } from './formatting'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

interface EventDiscoveryCardProps {
  event: UpcomingEvent
  cardIndex?: number
  nowMs?: number
  bookingError: string | null
  isAnyBookingPending: boolean
  onBookNow: (event: UpcomingEvent, triggerElement: HTMLElement | null) => void
}

const cardDateBadgeFormatter = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
})

function formatCardDateBadge(isoDateTime: string): string | null {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }
  return cardDateBadgeFormatter.format(parsed)
}

function formatSeatsLabel(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} left`
}

/**
 * Poster-first event discovery card with consistent 16:9 artwork, elevation on hover/focus-within,
 * crisp state indicators (Available, Limited availability, Free admission, Coming Soon, Sold Out,
 * Booking Closed), readable countdown, and violet Book Now action.
 */
export default function EventDiscoveryCard({
  event,
  cardIndex = 0,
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

  const cardStyle = { '--card-index': cardIndex } as CSSProperties

  return (
    <li className="event-card-reveal flex min-w-0" style={cardStyle}>
      <article className="group flex w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.08] bg-[#161C30] shadow-[0_18px_48px_-22px_rgba(8,11,20,0.9)] transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-1 hover:border-[#6D4AFF]/55 hover:shadow-[0_24px_56px_-18px_rgba(109,74,255,0.34)] focus-within:-translate-y-1 focus-within:border-[#6D4AFF]/60 focus-within:shadow-[0_24px_56px_-18px_rgba(109,74,255,0.34)]">
        <div>
          <div className="relative aspect-video w-full overflow-hidden bg-[#080B14]">
            <img
              src={imageSrc}
              alt=""
              onError={() => setFailedSrc(preferredSrc)}
              className="discovery-card-image h-full w-full object-cover object-[50%_20%]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#161C30] to-transparent"
            />

            <div className="absolute inset-x-3.5 top-3.5 flex items-center justify-between gap-2">
              {dateBadge !== null ? (
                <span className="inline-flex items-center rounded-lg border border-white/15 bg-[#080B14]/82 px-2.5 py-1 text-xs font-semibold text-[#F8FAFC] backdrop-blur-xs">
                  {dateBadge}
                </span>
              ) : (
                <span />
              )}
              <span className="inline-flex items-center rounded-full border border-[#A78BFA]/35 bg-[#101525]/82 px-2.5 py-0.5 text-xs font-medium text-[#A78BFA] capitalize backdrop-blur-xs">
                {event.category}
              </span>
            </div>
          </div>

          <div className="space-y-3 px-4 pt-3.5 pb-4 sm:px-5">
            <h3 className="min-w-0 break-words text-lg leading-snug font-bold tracking-tight text-[#F8FAFC] sm:text-xl">
              {event.name}
            </h3>

            <dl className="space-y-2 text-sm text-[#A3ADC2]">
              <div className="flex items-center gap-2">
                <dt className="sr-only">Venue</dt>
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                  className="shrink-0 text-[#22D3EE]"
                >
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
                <dd className="min-w-0 truncate font-medium text-[#F8FAFC]">{event.venue}</dd>
              </div>

              <div className="flex items-center gap-2">
                <dt className="sr-only">Starts</dt>
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                  className="shrink-0 text-[#A78BFA]"
                >
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
                <dd className="min-w-0 truncate text-[#A3ADC2]">
                  <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
                </dd>
              </div>
            </dl>

            {availability.isLimited && (
              <p className="inline-flex items-center rounded-full border border-[#FB923C]/45 bg-[#FB923C]/12 px-2.5 py-0.5 text-xs font-semibold text-[#FB923C]">
                Limited availability
              </p>
            )}

            {availability.isScheduled && !availability.isStarted && (
              <div className="space-y-1.5 rounded-xl border border-[#22D3EE]/25 bg-[#101525] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-full border border-[#22D3EE]/35 bg-[#22D3EE]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#22D3EE]">
                    Coming Soon
                  </span>
                  {availability.countdownLabel !== null && (
                    <span className="font-mono text-xs font-bold text-[#A78BFA]">
                      <span className="sr-only">Opens in </span>
                      {availability.countdownLabel}{' '}
                    </span>
                  )}
                </div>
                {availability.formattedReleaseDateTime !== null && (
                  <p className="text-[#A3ADC2]">
                    Tickets open{' '}
                    <time
                      dateTime={availability.bookingOpensAt ?? undefined}
                      className="font-semibold text-[#F8FAFC]"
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
              className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-2 text-xs text-[#FECDD3]"
            >
              {bookingError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3.5">
            <div>
              {availability.isFree ? (
                <p className="text-base font-bold text-[#34D399]">Free admission</p>
              ) : (
                <p className="inline-flex items-baseline gap-0.5 text-lg font-extrabold text-[#F8FAFC] tabular-nums">
                  <span className="sr-only">INR </span>
                  <span aria-hidden="true" className="text-[#A78BFA]">
                    ₹
                  </span>
                  <span>{formatIndianDecimalPrice(event.ticket_price)}</span>
                </p>
              )}
              <p
                className={`text-xs font-medium ${
                  availability.isStarted || availability.isSoldOut
                    ? 'text-[#FB7185]'
                    : availability.isLimited
                      ? 'text-[#FB923C]'
                      : availability.isScheduled
                        ? 'text-[#22D3EE]'
                        : 'text-[#34D399]'
                }`}
              >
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
              className={`inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] ${
                isActionDisabled
                  ? 'cursor-not-allowed bg-[#1C2440] text-[#94A3B8] opacity-75'
                  : 'btn-primary-gradient'
              }`}
            >
              {actionLabel}
            </button>
          </div>
        </div>
      </article>
    </li>
  )
}
