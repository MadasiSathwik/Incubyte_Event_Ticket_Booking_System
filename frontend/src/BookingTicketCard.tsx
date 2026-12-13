import { useState } from 'react'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'
import { formatLocalDateTime } from './formatting'
import {
  type CustomerBookingRecord,
  formatTicketQuantity,
  formatTicketTotalDisplay,
  type TicketPresentationKind,
} from './ticketWallet'

interface BookingTicketCardProps {
  booking: CustomerBookingRecord
  presentation: TicketPresentationKind
  canCancel: boolean
  ineligibleReason: string | null
  onRequestCancel: (booking: CustomerBookingRecord, triggerElement: HTMLButtonElement) => void
}

/**
 * Reusable digital admission ticket card matching the customer discovery dark-violet
 * and amber aesthetic, featuring category photography, perforated divider, stored totals,
 * and status-aware cancellation controls.
 */
export default function BookingTicketCard({
  booking,
  presentation,
  canCancel,
  ineligibleReason,
  onRequestCancel,
}: BookingTicketCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  const isCancelled = presentation === 'cancelled'
  const isPast = presentation === 'past'
  const isConfirmed = presentation === 'confirmed'

  const preferredSrc = resolveEventArtwork(booking.category ?? '', {
    eventCode: booking.event_code,
    eventName: booking.event_name,
    eventId: booking.event_id,
  })
  const imageSrc = failedSrc === preferredSrc ? FALLBACK_EVENT_ARTWORK : preferredSrc

  const primaryTitle =
    typeof booking.event_name === 'string' && booking.event_name.trim().length > 0
      ? booking.event_name
      : `Event #${booking.event_id}`

  const cardSurfaceClass = isCancelled
    ? 'border-white/8 bg-[#100e17] opacity-85'
    : isPast
      ? 'border-white/10 bg-[#13101d] opacity-95'
      : 'border-white/12 bg-[#14111f] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.88)] hover:border-amber-400/40'

  const statusBadgeClass = isCancelled
    ? 'border-rose-500/35 bg-rose-950/60 text-rose-200'
    : isPast
      ? 'border-zinc-500/40 bg-zinc-800/80 text-zinc-200'
      : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'

  const statusDotClass = isCancelled
    ? 'bg-rose-400'
    : isPast
      ? 'bg-zinc-400'
      : 'bg-emerald-400'

  const statusLabel = isCancelled ? 'Cancelled' : isPast ? 'Past' : 'Confirmed'

  const notchBorderClass = isCancelled
    ? 'border-white/10'
    : isPast
      ? 'border-white/12'
      : 'border-amber-400/30'

  return (
    <li className="booking-ticket-reveal flex min-w-0">
      <article
        className={`flex w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border transition-[border-color] duration-200 ${cardSurfaceClass}`}
      >
        <div>
          {/* Poster Artwork Banner */}
          <div className="relative h-36 overflow-hidden bg-[#09080f] sm:h-40">
            <img
              src={imageSrc}
              alt=""
              onError={() => setFailedSrc(preferredSrc)}
              className={`h-full w-full object-cover object-[50%_20%] ${
                isCancelled ? 'opacity-45 grayscale-[55%]' : isPast ? 'opacity-70 saturate-75' : 'opacity-90'
              }`}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#14111f] via-[#14111f]/35 to-black/35"
            />

            <div className="absolute inset-x-4 top-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {typeof booking.category === 'string' && booking.category.trim().length > 0 && (
                  <span className="inline-flex items-center rounded-full bg-fuchsia-600/85 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white capitalize backdrop-blur-xs">
                    {booking.category}
                  </span>
                )}
                {typeof booking.event_code === 'string' && booking.event_code.trim().length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-white/15 bg-[#09080f]/80 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-zinc-200 backdrop-blur-xs">
                    {booking.event_code}
                  </span>
                )}
              </div>

              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tracking-wide backdrop-blur-xs ${statusBadgeClass}`}
              >
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${statusDotClass}`} />
                {statusLabel}
              </span>
            </div>
          </div>

          {/* Ticket Title & Reference Stub */}
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-3.5 pb-4 sm:px-6">
            <div className="min-w-0 flex-1">
              <h3
                className={`min-w-0 break-words text-lg leading-snug font-extrabold tracking-[-0.02em] sm:text-xl ${
                  isCancelled ? 'text-zinc-300' : 'text-white'
                }`}
              >
                {primaryTitle}
              </h3>
              {isPast && (
                <p className="mt-1 text-xs font-medium text-zinc-400">
                  Confirmed reservation · event has started
                </p>
              )}
            </div>

            <div className="shrink-0 text-right">
              <p className="text-[10px] font-semibold tracking-[0.18em] text-zinc-400 uppercase">
                Booking Ref
              </p>
              <p
                className={`mt-0.5 font-mono text-lg font-black tracking-tight tabular-nums ${
                  isCancelled
                    ? 'text-zinc-400 line-through decoration-zinc-500/70'
                    : isConfirmed
                      ? 'text-amber-300'
                      : 'text-zinc-200'
                }`}
              >
                #{booking.id}
              </p>
            </div>
          </div>

          {/* Perforated Ticket Seam */}
          <div aria-hidden="true" className="flex items-center">
            <span className={`-ml-2.5 h-5 w-5 shrink-0 rounded-full border bg-[#09080f] ${notchBorderClass}`} />
            <div className={`w-full border-t-2 border-dashed ${notchBorderClass}`} />
            <span className={`-mr-2.5 h-5 w-5 shrink-0 rounded-full border bg-[#09080f] ${notchBorderClass}`} />
          </div>

          {/* Metadata Stub Grid */}
          <dl className="grid grid-cols-1 gap-x-5 gap-y-3.5 px-5 py-4 text-sm sm:grid-cols-2 sm:px-6">
            {typeof booking.venue === 'string' && booking.venue.trim().length > 0 ? (
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
                  Venue
                </dt>
                <dd className="mt-1 break-words font-medium text-zinc-100">{booking.venue}</dd>
              </div>
            ) : (
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
                  Event ID
                </dt>
                <dd className="mt-1 font-mono font-semibold text-zinc-100">#{booking.event_id}</dd>
              </div>
            )}

            {typeof booking.starts_at === 'string' && booking.starts_at.trim().length > 0 && (
              <div className="min-w-0">
                <dt className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
                  Event date
                </dt>
                <dd className="mt-1 break-words font-medium text-zinc-100">
                  <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
                </dd>
              </div>
            )}

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
                Tickets
              </dt>
              <dd className="mt-1 font-medium text-zinc-100">
                {formatTicketQuantity(booking.tickets)}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
                Total paid
              </dt>
              <dd
                className={`mt-1 font-semibold tabular-nums ${
                  isCancelled ? 'text-zinc-400 line-through' : 'text-amber-300'
                }`}
              >
                {formatTicketTotalDisplay(booking.total_price)}
              </dd>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <dt className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
                Booked on
              </dt>
              <dd className="mt-1 break-words font-medium text-zinc-300">
                <time dateTime={booking.booked_at}>{formatLocalDateTime(booking.booked_at)}</time>
              </dd>
            </div>
          </dl>
        </div>

        <div className="border-t border-white/10 bg-[#110e1b]/80 px-5 py-3.5 sm:px-6">
          {canCancel ? (
            <button
              type="button"
              onClick={(event) => onRequestCancel(booking, event.currentTarget)}
              className="inline-flex w-full items-center justify-center rounded-full border border-rose-500/45 bg-rose-950/35 px-4 py-2 text-xs font-bold tracking-wider text-rose-200 uppercase transition-colors duration-150 hover:border-rose-400 hover:bg-rose-900/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#14111f] sm:w-auto"
            >
              Cancel booking
            </button>
          ) : ineligibleReason !== null ? (
            <p className="text-xs font-medium text-zinc-400">{ineligibleReason}</p>
          ) : isCancelled ? (
            <p className="text-xs font-medium text-zinc-400">
              This reservation is void and no longer valid for event admission.
            </p>
          ) : isPast ? (
            <p className="text-xs font-medium text-zinc-400">
              Online cancellation closes once the event begins.
            </p>
          ) : (
            <p className="text-xs font-medium text-zinc-400">
              Online cancellation is unavailable for this booking.
            </p>
          )}
        </div>
      </article>
    </li>
  )
}
