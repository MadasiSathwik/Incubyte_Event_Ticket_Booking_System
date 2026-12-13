import { type KeyboardEvent as ReactKeyboardEvent, useState } from 'react'
import { getCustomerEventAvailability } from './eventAvailability'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'
import { formatIndianDecimalPrice, formatLocalDateTime } from './formatting'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

interface FeaturedEventHeroProps {
  event: UpcomingEvent
  featuredIndex: number
  totalEvents: number
  nowMs?: number
  isAnyBookingPending: boolean
  bookingError: string | null
  onBookNow: (event: UpcomingEvent, triggerElement: HTMLElement | null) => void
  onPreviousSlide: () => void
  onNextSlide: () => void
  onSelectSlide?: (index: number) => void
}

function formatDateChip(isoDateTime: string): string | null {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(parsed)
}

function formatSeatsLabel(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} available`
}

/**
 * Wide cinematic featured-event hero (60-70% desktop viewport height) keeping
 * live stage photography vibrant and clear, with editorial typography, carousel
 * navigation, and a prominent Book Now action opening the dedicated booking drawer.
 */
export default function FeaturedEventHero({
  event,
  featuredIndex,
  totalEvents,
  nowMs = Date.now(),
  isAnyBookingPending,
  bookingError,
  onBookNow,
  onPreviousSlide,
  onNextSlide,
}: FeaturedEventHeroProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const preferredSrc = resolveEventArtwork(event.category, {
    eventCode: event.event_code,
    eventName: event.name,
    eventId: event.id,
  })
  const imageSrc = failedSrc === preferredSrc ? FALLBACK_EVENT_ARTWORK : preferredSrc

  const dateChip = formatDateChip(event.starts_at)
  const hasMultipleEvents = totalEvents > 1
  const availability = getCustomerEventAvailability(event, nowMs)
  const isActionDisabled = !availability.canBook || isAnyBookingPending
  const actionLabel = availability.isStarted
    ? 'Booking Closed'
    : availability.isScheduled
      ? 'Not Open Yet'
      : availability.isSoldOut
        ? 'Sold Out'
        : 'Book Now'

  function handleKeyDown(keyboardEvent: ReactKeyboardEvent<HTMLElement>) {
    if (
      !hasMultipleEvents ||
      keyboardEvent.altKey ||
      keyboardEvent.ctrlKey ||
      keyboardEvent.metaKey
    ) {
      return
    }
    if (keyboardEvent.key === 'ArrowLeft') {
      keyboardEvent.preventDefault()
      onPreviousSlide()
    } else if (keyboardEvent.key === 'ArrowRight') {
      keyboardEvent.preventDefault()
      onNextSlide()
    }
  }

  return (
    <section
      aria-label="Featured event"
      onKeyDown={handleKeyDown}
      className="relative overflow-hidden rounded-3xl bg-[#120f1c] shadow-[0_32px_96px_-24px_rgba(0,0,0,0.9)]"
    >
      <article className="group relative flex min-h-[440px] flex-col justify-end overflow-hidden sm:min-h-[500px] lg:h-[64vh] lg:min-h-[540px] lg:max-h-[720px]">
        <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#09080f] select-none">
          <img
            src={imageSrc}
            alt=""
            onError={() => setFailedSrc(preferredSrc)}
            className="discovery-hero-image h-full w-full object-cover object-[50%_20%] opacity-95"
          />
          {/* Bottom-only directional fade preserving upper/mid stage lighting and crowd vibrancy */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#09080f]/95 via-[#09080f]/35 to-transparent" />
          <div className="hidden lg:block lg:absolute lg:inset-0 lg:bg-gradient-to-r lg:from-[#09080f]/80 lg:via-[#09080f]/20 lg:to-transparent" />
        </div>

        <div className="relative z-10 flex w-full flex-col justify-between gap-6 p-5 sm:p-8 lg:flex-row lg:items-end lg:gap-10 lg:p-12">
          <div key={event.id} className="min-w-0 flex-1 space-y-4">
            <div className="hero-content-stagger-1 flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center rounded-full bg-fuchsia-500/85 px-3 py-1 text-[11px] font-bold tracking-[0.18em] text-white uppercase shadow-[0_6px_18px_-6px_rgba(217,70,239,0.75)]">
                Featured
              </span>
              <span className="inline-flex items-center rounded-full border border-white/25 bg-black/45 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200 capitalize backdrop-blur-xs">
                {event.category}
              </span>
              {dateChip !== null && (
                <span className="inline-flex items-center rounded-full border border-white/20 bg-black/45 px-3 py-1 text-xs font-semibold tracking-wide text-white backdrop-blur-xs">
                  {dateChip}
                </span>
              )}
              {availability.isScheduled && !availability.isStarted && (
                <span className="inline-flex items-center rounded-full border border-violet-300/45 bg-violet-600/80 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-white uppercase backdrop-blur-xs">
                  Coming Soon
                </span>
              )}
              {availability.isLimited && (
                <span className="inline-flex items-center rounded-full border border-amber-300/50 bg-amber-400/20 px-3 py-1 text-[11px] font-bold tracking-[0.14em] text-amber-200 uppercase backdrop-blur-xs">
                  Limited availability
                </span>
              )}
            </div>

            <h3 className="hero-content-stagger-2 max-w-3xl text-3xl leading-[0.96] font-black tracking-[-0.035em] text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)] sm:text-5xl lg:text-6xl xl:text-[4.25rem]">
              {event.name}
            </h3>

            <dl className="hero-content-stagger-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-zinc-100 sm:text-base">
              <div className="inline-flex items-center gap-2">
                <dt className="sr-only">Venue</dt>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="text-amber-300">
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
                <dd className="font-semibold text-white">{event.venue}</dd>
              </div>

              <div className="inline-flex items-center gap-2">
                <dt className="sr-only">Starts</dt>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="text-fuchsia-300">
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
                <dd className="text-zinc-200">
                  <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
                </dd>
              </div>

              <div>
                <dt className="sr-only">Availability</dt>
                <dd className="rounded-full bg-white/10 px-3 py-0.5 text-xs font-semibold text-amber-200">
                  {availability.isStarted
                    ? 'Event started'
                    : availability.isScheduled
                      ? 'Ticket sales scheduled'
                      : availability.isSoldOut
                        ? 'No seats remaining'
                        : formatSeatsLabel(event.seats_available)}
                </dd>
              </div>
            </dl>

            {availability.isScheduled && !availability.isStarted && (
              <div className="hero-content-stagger-3 inline-flex flex-wrap items-center gap-3 rounded-2xl border border-violet-400/35 bg-[#171228]/85 px-4 py-2.5 text-sm backdrop-blur-xs">
                {availability.formattedReleaseDateTime !== null && (
                  <span className="text-zinc-200">
                    Tickets open{' '}
                    <time
                      dateTime={availability.bookingOpensAt ?? undefined}
                      className="font-semibold text-amber-200"
                    >
                      {availability.formattedReleaseDateTime}
                    </time>
                  </span>
                )}
                {availability.countdownLabel !== null && (
                  <span className="inline-flex items-center rounded-full border border-amber-400/35 bg-amber-400/15 px-3 py-0.5 font-mono text-xs font-bold tracking-wider text-amber-300">
                    <span className="sr-only">Opens in </span>
                    {availability.countdownLabel}{' '}
                  </span>
                )}
              </div>
            )}

            {bookingError !== null && (
              <div
                role="alert"
                className="max-w-xl rounded-xl border border-rose-400/50 bg-rose-950/75 px-3.5 py-2.5 text-sm text-rose-100"
              >
                {bookingError}
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-4 sm:flex-row sm:items-end lg:flex-col lg:items-end">
            {hasMultipleEvents && (
              <div className="flex flex-wrap items-center gap-3 self-start lg:self-end">
                <div className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/55 p-1 backdrop-blur-xs">
                  <button
                    type="button"
                    aria-label="Previous featured event"
                    onClick={onPreviousSlide}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-100 transition-colors duration-150 hover:bg-amber-400 hover:text-[#09080f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12.5 5 7.5 10l5 5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <span className="min-w-[4.25rem] px-2 text-center font-mono text-xs font-bold text-white tabular-nums">
                    {String(featuredIndex + 1).padStart(2, '0')} / {String(totalEvents).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    aria-label="Next featured event"
                    onClick={onNextSlide}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-zinc-100 transition-colors duration-150 hover:bg-amber-400 hover:text-[#09080f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M7.5 5 12.5 10l-5 5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </div>

                <div
                  role="progressbar"
                  aria-label="Featured event progress"
                  aria-valuemin={1}
                  aria-valuemax={totalEvents}
                  aria-valuenow={featuredIndex + 1}
                  aria-valuetext={`Event ${featuredIndex + 1} of ${totalEvents}: ${event.name}`}
                  className="h-1.5 w-20 overflow-hidden rounded-full bg-white/25 backdrop-blur-xs sm:w-28"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-fuchsia-400 transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${((featuredIndex + 1) / totalEvents) * 100}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/15 bg-black/55 px-5 py-3.5 backdrop-blur-xs sm:min-w-[290px]">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.2em] text-zinc-300 uppercase">
                  {availability.isFree ? 'Admission' : 'Tickets from'}
                </p>
                {availability.isFree ? (
                  <p className="mt-0.5 text-xl font-black tracking-tight text-amber-300">
                    Free admission
                  </p>
                ) : (
                  <p className="mt-0.5 inline-flex items-baseline gap-0.5 text-2xl font-black text-amber-300">
                    <span className="sr-only">INR </span>
                    <span aria-hidden="true">₹</span>
                    <span>{formatIndianDecimalPrice(event.ticket_price)}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={isActionDisabled}
                onClick={(clickEvent) => onBookNow(event, clickEvent.currentTarget)}
                className="inline-flex items-center justify-center rounded-full bg-amber-400 px-6 py-3 text-sm font-extrabold tracking-wide text-[#09080f] shadow-[0_10px_28px_-10px_rgba(251,191,36,0.85)] transition-[background-color,transform] duration-150 hover:bg-amber-300 active:translate-y-px active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09080f] disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300 disabled:shadow-none"
              >
                {actionLabel}
              </button>
            </div>
          </div>
        </div>
      </article>
    </section>
  )
}
