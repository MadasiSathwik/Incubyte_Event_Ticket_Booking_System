import { type PersistedBookingRecoveryRecord } from './bookingRecoveryStorage'
import {
  calculateBookingTotalDecimal,
  formatIndianDecimalPrice,
  formatLocalDateTime,
} from './formatting'

interface BookingRecoveryBannerProps {
  records: PersistedBookingRecoveryRecord[]
  retryingKey: string | null
  isAnyBookingPending: boolean
  errorMessages: Record<string, string>
  storageUnavailable: boolean
  onRetryBooking: (record: PersistedBookingRecoveryRecord) => void
  onViewMyBookings?: () => void
}

/**
 * Accessible recovery panel shown after an ambiguous booking outcome or page refresh,
 * allowing customers to check My Bookings or replay the exact original booking request.
 */
export default function BookingRecoveryBanner({
  records,
  retryingKey,
  isAnyBookingPending,
  errorMessages,
  storageUnavailable,
  onRetryBooking,
  onViewMyBookings,
}: BookingRecoveryBannerProps) {
  if (records.length === 0 && !storageUnavailable) {
    return null
  }

  return (
    <section
      aria-labelledby={records.length > 0 ? 'booking-recovery-heading' : undefined}
      aria-label={records.length === 0 ? 'Booking storage notice' : undefined}
      className="space-y-4 rounded-2xl border border-[#FB923C]/40 bg-[#161C30] p-5 shadow-[0_20px_54px_-24px_rgba(8,11,20,0.95)]"
    >
      {storageUnavailable && (
        <p
          role="note"
          className="rounded-xl border border-[#FB923C]/35 bg-[#FB923C]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FED7AA]"
        >
          Browser storage is unavailable in this session. Refreshing this page may interrupt
          booking recovery until your booking is confirmed.
        </p>
      )}

      {records.length > 0 && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#FB923C]">Pending Booking Recovery</p>
              <h3
                id="booking-recovery-heading"
                className="text-base font-bold tracking-tight text-[#F8FAFC] sm:text-lg"
              >
                Your previous booking could not be confirmed.
              </h3>
              <p className="text-sm text-[#A3ADC2]">
                Check its status before making another booking.
              </p>
            </div>

            {onViewMyBookings !== undefined && (
              <button
                type="button"
                disabled={retryingKey !== null}
                onClick={onViewMyBookings}
                className="inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-50"
              >
                View My Bookings
              </button>
            )}
          </div>

          <ul className="space-y-3">
            {records.map((record) => {
              const ticketLabel = `${record.quantity} ${record.quantity === 1 ? 'ticket' : 'tickets'}`
              const totalDecimal = calculateBookingTotalDecimal(
                record.expectedTicketPrice,
                record.quantity,
              )
              const isFree =
                totalDecimal === '0.00' || Number(record.expectedTicketPrice) === 0
              const isThisRetrying = retryingKey === record.idempotencyKey
              const isButtonDisabled = isAnyBookingPending || retryingKey !== null
              const errorMessage = errorMessages[record.idempotencyKey] ?? null

              return (
                <li
                  key={record.idempotencyKey}
                  className="flex flex-col gap-4 rounded-xl border border-white/[0.08] bg-[#101525] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="break-words text-sm font-semibold text-[#F8FAFC] sm:text-base">
                        {record.eventName}
                      </p>
                      <span className="inline-flex items-center rounded-full border border-[#A78BFA]/35 bg-[#161C30] px-2.5 py-0.5 text-xs font-medium text-[#A78BFA]">
                        {ticketLabel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A3ADC2]">
                      <span>{record.expectedVenue}</span>
                      <time dateTime={record.expectedStartsAt}>
                        {formatLocalDateTime(record.expectedStartsAt)}
                      </time>
                      <span className="font-mono font-semibold text-[#F8FAFC] tabular-nums">
                        {isFree
                          ? 'Free admission'
                          : totalDecimal !== null
                            ? `₹${formatIndianDecimalPrice(totalDecimal)}`
                            : `₹${formatIndianDecimalPrice(record.expectedTicketPrice)}`}
                      </span>
                    </div>

                    {errorMessage !== null && (
                      <div
                        role="alert"
                        className="mt-2 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-2 text-xs text-[#FECDD3]"
                      >
                        {errorMessage}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isButtonDisabled}
                    onClick={() => onRetryBooking(record)}
                    className="btn-primary-gradient inline-flex shrink-0 items-center justify-center rounded-xl px-4 py-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {isThisRetrying ? 'Retrying booking…' : 'Retry booking'}
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
