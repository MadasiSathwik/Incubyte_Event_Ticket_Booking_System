import { type CSSProperties, useState } from 'react'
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
  cardIndex?: number
  presentation: TicketPresentationKind
  canCancel: boolean
  ineligibleReason: string | null
  onRequestCancel: (booking: CustomerBookingRecord, triggerElement: HTMLButtonElement) => void
}

/**
 * Digital admission ticket card combining dark-violet surfaces, consistent category event
 * artwork, perforated tear seam, original historical totals, and cancellation controls.
 */
export default function BookingTicketCard({
  booking,
  cardIndex = 0,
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
    ? 'border-white/[0.06] bg-[#101525] opacity-85'
    : isPast
      ? 'border-white/[0.08] bg-[#13192C] opacity-95'
      : 'border-white/10 bg-[#161C30] shadow-[0_22px_56px_-22px_rgba(8,11,20,0.92)] hover:border-[#6D4AFF]/55 hover:shadow-[0_24px_56px_-18px_rgba(109,74,255,0.28)]'

  const statusBadgeClass = isCancelled
    ? 'border-[#FB7185]/35 bg-[#FB7185]/15 text-[#FECDD3]'
    : isPast
      ? 'border-slate-500/35 bg-[#1C2440]/90 text-[#A3ADC2]'
      : 'border-[#34D399]/35 bg-[#34D399]/15 text-[#A7F3D0]'

  const statusDotClass = isCancelled
    ? 'bg-[#FB7185]'
    : isPast
      ? 'bg-[#94A3B8]'
      : 'bg-[#34D399]'

  const statusLabel = isCancelled ? 'Cancelled' : isPast ? 'Past' : 'Confirmed'

  const notchBorderClass = isCancelled
    ? 'border-white/[0.08]'
    : isPast
      ? 'border-white/10'
      : 'border-[#6D4AFF]/35'

  const cardStyle = { '--card-index': cardIndex } as CSSProperties

  return (
    <li className="booking-ticket-reveal flex min-w-0" style={cardStyle}>
      <article
        className={`flex w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border transition-[border-color,box-shadow] duration-200 ${cardSurfaceClass}`}
      >
        <div>
          {/* Poster Artwork Banner */}
          <div className="relative h-36 overflow-hidden bg-[#080B14] sm:h-40">
            <img
              src={imageSrc}
              alt=""
              onError={() => setFailedSrc(preferredSrc)}
              className={`h-full w-full object-cover object-[50%_20%] ${
                isCancelled ? 'opacity-40 grayscale-[55%]' : isPast ? 'opacity-70 saturate-75' : 'opacity-90'
              }`}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161C30] via-[#161C30]/40 to-[#080B14]/45"
            />

            <div className="absolute inset-x-4 top-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {typeof booking.category === 'string' && booking.category.trim().length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-[#A78BFA]/35 bg-[#101525]/82 px-2.5 py-0.5 text-xs font-medium text-[#A78BFA] capitalize backdrop-blur-xs">
                    {booking.category}
                  </span>
                )}
                {typeof booking.event_code === 'string' && booking.event_code.trim().length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-white/15 bg-[#080B14]/82 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#F8FAFC] backdrop-blur-xs">
                    {booking.event_code}
                  </span>
                )}
              </div>

              <span
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold backdrop-blur-xs ${statusBadgeClass}`}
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
                className={`min-w-0 break-words text-lg leading-snug font-bold tracking-tight sm:text-xl ${
                  isCancelled ? 'text-[#A3ADC2]' : 'text-[#F8FAFC]'
                }`}
              >
                {primaryTitle}
              </h3>
              {isPast && (
                <p className="mt-1 text-xs font-medium text-[#94A3B8]">
                  Confirmed reservation · event has started
                </p>
              )}
            </div>

            <div className="shrink-0 text-right">
              <p className="text-[11px] font-medium text-[#94A3B8]">Booking Ref</p>
              <p
                className={`mt-0.5 font-mono text-lg font-extrabold tracking-tight tabular-nums ${
                  isCancelled
                    ? 'text-[#94A3B8] line-through decoration-slate-500/70'
                    : isConfirmed
                      ? 'text-[#A78BFA]'
                      : 'text-[#F8FAFC]'
                }`}
              >
                #{booking.id}
              </p>
            </div>
          </div>

          {/* Perforated Ticket Seam */}
          <div aria-hidden="true" className="flex items-center">
            <span className={`-ml-2.5 h-5 w-5 shrink-0 rounded-full border bg-[#080B14] ${notchBorderClass}`} />
            <div className={`w-full border-t-2 border-dashed ${notchBorderClass}`} />
            <span className={`-mr-2.5 h-5 w-5 shrink-0 rounded-full border bg-[#080B14] ${notchBorderClass}`} />
          </div>

          {/* Metadata Stub Grid */}
          <dl className="grid grid-cols-1 gap-x-5 gap-y-3.5 px-5 py-4 text-sm sm:grid-cols-2 sm:px-6">
            {typeof booking.venue === 'string' && booking.venue.trim().length > 0 ? (
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Venue</dt>
                <dd className="mt-1 break-words font-medium text-[#F8FAFC]">{booking.venue}</dd>
              </div>
            ) : (
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Event ID</dt>
                <dd className="mt-1 font-mono font-semibold text-[#F8FAFC]">#{booking.event_id}</dd>
              </div>
            )}

            {typeof booking.starts_at === 'string' && booking.starts_at.trim().length > 0 && (
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Event date</dt>
                <dd className="mt-1 break-words font-medium text-[#F8FAFC]">
                  <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
                </dd>
              </div>
            )}

            <div className="min-w-0">
              <dt className="text-xs font-medium text-[#94A3B8]">Tickets</dt>
              <dd className="mt-1 font-medium text-[#F8FAFC]">
                {formatTicketQuantity(booking.tickets)}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-xs font-medium text-[#94A3B8]">Booking total</dt>
              <dd
                className={`mt-1 font-bold tabular-nums ${
                  isCancelled ? 'text-[#94A3B8] line-through' : 'text-[#22D3EE]'
                }`}
              >
                {formatTicketTotalDisplay(booking.total_price)}
              </dd>
            </div>

            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs font-medium text-[#94A3B8]">Booked on</dt>
              <dd className="mt-1 break-words font-medium text-[#A3ADC2]">
                <time dateTime={booking.booked_at}>{formatLocalDateTime(booking.booked_at)}</time>
              </dd>
            </div>
          </dl>
        </div>

        <div className="border-t border-white/[0.08] bg-[#101525]/85 px-5 py-3.5 sm:px-6">
          {canCancel ? (
            <button
              type="button"
              onClick={(event) => onRequestCancel(booking, event.currentTarget)}
              className="inline-flex w-full items-center justify-center rounded-xl border border-[#FB7185]/35 bg-[#FB7185]/10 px-4 py-2 text-xs font-semibold text-[#FECDD3] transition-colors duration-150 hover:border-[#FB7185]/65 hover:bg-[#FB7185]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] sm:w-auto"
            >
              Cancel booking
            </button>
          ) : ineligibleReason !== null ? (
            <p className="text-xs font-medium text-[#94A3B8]">{ineligibleReason}</p>
          ) : isCancelled ? (
            <p className="text-xs font-medium text-[#94A3B8]">
              This reservation is void and no longer valid for event admission.
            </p>
          ) : isPast ? (
            <p className="text-xs font-medium text-[#94A3B8]">
              Online cancellation closes once the event begins.
            </p>
          ) : (
            <p className="text-xs font-medium text-[#94A3B8]">
              Online cancellation is unavailable for this booking.
            </p>
          )}
        </div>
      </article>
    </li>
  )
}
