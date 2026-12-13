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

const heroDateChipFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

function formatDateChip(isoDateTime: string): string | null {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return null
  }
  return heroDateChipFormatter.format(parsed)
}

function formatSeatsLabel(seatsAvailable: number): string {
  return `${seatsAvailable} ${seatsAvailable === 1 ? 'seat' : 'seats'} available`
}

/**
 * Wide cinematic featured-event showcase keeping performer lighting vivid while framing
 * editorial typography, violet actions, crossfade slide transitions, compact progress indicator,
 * and keyboard Left/Right navigation.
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
      className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#101525] shadow-[0_32px_96px_-24px_rgba(8,11,20,0.95)]"
    >
      <article className="group relative flex min-h-[340px] flex-col justify-end overflow-hidden sm:min-h-[380px] lg:min-h-[400px] lg:max-h-[480px] xl:min-h-[430px] xl:max-h-[510px]">
        <div
          key={event.id}
          className="hero-crossfade-slide pointer-events-none absolute inset-0 overflow-hidden bg-[#080B14] select-none"
        >
          <img
            src={imageSrc}
            alt=""
            onError={() => setFailedSrc(preferredSrc)}
            className="discovery-hero-image h-full w-full object-cover object-[50%_20%] opacity-95"
          />
          {/* Deep midnight-navy cinematic scrims preserving upper performer stage composition */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#080B14] via-[#080B14]/45 to-transparent" />
          <div className="hidden lg:block lg:absolute lg:inset-0 lg:bg-gradient-to-r lg:from-[#080B14]/88 lg:via-[#080B14]/28 lg:to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-tr from-[#6D4AFF]/15 via-transparent to-[#22D3EE]/10" />
        </div>

        <div className="relative z-10 flex w-full flex-col justify-between gap-6 p-5 sm:p-7 lg:flex-row lg:items-end lg:gap-10 lg:p-10">
          <div key={event.id} className="min-w-0 flex-1 space-y-4">
            <div className="hero-content-stagger-1 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-gradient-to-r from-[#6D4AFF] to-[#5341CF] px-3 py-1 text-[11px] font-semibold text-white shadow-[0_6px_18px_-6px_rgba(109,74,255,0.85)]">
                Featured
              </span>
              <span className="inline-flex items-center rounded-full border border-white/20 bg-[#101525]/75 px-3 py-1 text-xs font-medium text-[#A78BFA] capitalize backdrop-blur-xs">
                {event.category}
              </span>
              {dateChip !== null && (
                <span className="inline-flex items-center rounded-full border border-white/15 bg-[#101525]/75 px-3 py-1 text-xs font-medium text-[#F8FAFC] backdrop-blur-xs">
                  {dateChip}
                </span>
              )}
              {availability.isScheduled && !availability.isStarted && (
                <span className="inline-flex items-center rounded-full border border-[#22D3EE]/45 bg-[#101525]/80 px-3 py-1 text-xs font-semibold text-[#22D3EE] backdrop-blur-xs">
                  Coming Soon
                </span>
              )}
              {availability.isLimited && (
                <span className="inline-flex items-center rounded-full border border-[#FB923C]/50 bg-[#FB923C]/15 px-3 py-1 text-xs font-semibold text-[#FB923C] backdrop-blur-xs">
                  Limited availability
                </span>
              )}
            </div>

            <h3 className="hero-content-stagger-2 max-w-3xl break-words text-3xl leading-[1.02] font-extrabold tracking-[-0.03em] text-[#F8FAFC] drop-shadow-[0_6px_28px_rgba(8,11,20,0.9)] sm:text-5xl lg:text-6xl xl:text-[4rem]">
              {event.name}
            </h3>

            <dl className="hero-content-stagger-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-[#F8FAFC] sm:text-base">
              <div className="inline-flex items-center gap-2">
                <dt className="sr-only">Venue</dt>
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                  className="shrink-0 text-[#22D3EE]"
                >
                  <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                  <circle cx="12" cy="11" r="2.2" />
                </svg>
                <dd className="font-semibold text-[#F8FAFC]">{event.venue}</dd>
              </div>

              <div className="inline-flex items-center gap-2">
                <dt className="sr-only">Starts</dt>
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                  className="shrink-0 text-[#A78BFA]"
                >
                  <rect x="3" y="4" width="18" height="18" rx="2" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
                <dd className="text-[#A3ADC2]">
                  <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
                </dd>
              </div>

              <div>
                <dt className="sr-only">Availability</dt>
                <dd
                  className={`rounded-full border px-3 py-0.5 text-xs font-semibold backdrop-blur-xs ${
                    availability.isStarted || availability.isSoldOut
                      ? 'border-[#FB7185]/40 bg-[#FB7185]/15 text-[#FECDD3]'
                      : availability.isLimited
                        ? 'border-[#FB923C]/45 bg-[#FB923C]/15 text-[#FED7AA]'
                        : availability.isScheduled
                          ? 'border-[#22D3EE]/35 bg-[#101525]/80 text-[#A5F3FC]'
                          : 'border-[#34D399]/35 bg-[#34D399]/15 text-[#A7F3D0]'
                  }`}
                >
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
              <div className="hero-content-stagger-3 inline-flex flex-wrap items-center gap-3 rounded-2xl border border-[#22D3EE]/30 bg-[#101525]/88 px-4 py-2.5 text-sm backdrop-blur-xs">
                {availability.formattedReleaseDateTime !== null && (
                  <span className="text-[#A3ADC2]">
                    Tickets open{' '}
                    <time
                      dateTime={availability.bookingOpensAt ?? undefined}
                      className="font-semibold text-[#F8FAFC]"
                    >
                      {availability.formattedReleaseDateTime}
                    </time>
                  </span>
                )}
                {availability.countdownLabel !== null && (
                  <span className="inline-flex items-center rounded-full border border-[#6D4AFF]/45 bg-[#6D4AFF]/20 px-3 py-0.5 font-mono text-xs font-bold text-[#A78BFA]">
                    <span className="sr-only">Opens in </span>
                    {availability.countdownLabel}{' '}
                  </span>
                )}
              </div>
            )}

            {bookingError !== null && (
              <div
                role="alert"
                className="max-w-xl rounded-xl border border-[#FB7185]/45 bg-[#FB7185]/15 px-3.5 py-2.5 text-sm text-[#FECDD3] backdrop-blur-xs"
              >
                {bookingError}
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-stretch gap-4 sm:flex-row sm:items-end lg:flex-col lg:items-end">
            {hasMultipleEvents && (
              <div className="flex flex-wrap items-center gap-3 self-start lg:self-end">
                <div className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-[#101525]/80 p-1 backdrop-blur-md">
                  <button
                    type="button"
                    aria-label="Previous featured event"
                    onClick={onPreviousSlide}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#F8FAFC] transition-colors duration-150 hover:bg-[#6D4AFF] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
                  >
                    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12.5 5 7.5 10l5 5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <span className="min-w-[4.25rem] px-2 text-center font-mono text-xs font-bold text-[#F8FAFC] tabular-nums">
                    {String(featuredIndex + 1).padStart(2, '0')} / {String(totalEvents).padStart(2, '0')}
                  </span>
                  <button
                    type="button"
                    aria-label="Next featured event"
                    onClick={onNextSlide}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#F8FAFC] transition-colors duration-150 hover:bg-[#6D4AFF] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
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
                  className="h-1.5 w-20 overflow-hidden rounded-full bg-white/20 backdrop-blur-xs sm:w-28"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#6D4AFF] to-[#22D3EE] transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${((featuredIndex + 1) / totalEvents) * 100}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/12 bg-[#101525]/82 px-5 py-3.5 backdrop-blur-md sm:min-w-[290px]">
              <div>
                <p className="text-xs font-medium text-[#A3ADC2]">
                  {availability.isFree ? 'Admission' : 'Tickets from'}
                </p>
                {availability.isFree ? (
                  <p className="mt-0.5 text-xl font-bold tracking-tight text-[#34D399]">
                    Free admission
                  </p>
                ) : (
                  <p className="mt-0.5 inline-flex items-baseline gap-0.5 text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
                    <span className="sr-only">INR </span>
                    <span aria-hidden="true" className="text-[#A78BFA]">
                      ₹
                    </span>
                    <span>{formatIndianDecimalPrice(event.ticket_price)}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={isActionDisabled}
                onClick={(clickEvent) => onBookNow(event, clickEvent.currentTarget)}
                className="btn-primary-gradient inline-flex items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed"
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
