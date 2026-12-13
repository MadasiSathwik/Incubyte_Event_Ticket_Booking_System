import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatLocalDateTime } from './formatting'
import {
  type CustomerBookingRecord,
  formatTicketQuantity,
  formatTicketTotalDisplay,
} from './ticketWallet'

interface CancelBookingDialogProps {
  booking: CustomerBookingRecord
  isCancelling: boolean
  errorMessage: string | null
  onKeepBooking: () => void
  onConfirmCancellation: () => void
}

/**
 * Accessible portal confirmation dialog with body scroll lock, Escape handling,
 * keyboard focus trapping, and event/booking summary without unsupported refund promises.
 */
export default function CancelBookingDialog({
  booking,
  isCancelling,
  errorMessage,
  onKeepBooking,
  onConfirmCancellation,
}: CancelBookingDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const keepButtonRef = useRef<HTMLButtonElement>(null)

  const eventTitle =
    typeof booking.event_name === 'string' && booking.event_name.trim().length > 0
      ? booking.event_name
      : `Event #${booking.event_id}`

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  useEffect(() => {
    keepButtonRef.current?.focus()
  }, [booking.id])

  useEffect(() => {
    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isCancelling) {
        event.preventDefault()
        onKeepBooking()
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [isCancelling, onKeepBooking])

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || dialogRef.current === null) {
      return
    }

    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )

    if (focusable.length === 0) {
      return
    }

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement

    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="cancel-backdrop-reveal fixed inset-0 z-50 flex items-center justify-center bg-[#080B14]/75 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isCancelling) {
          onKeepBooking()
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-booking-dialog-title"
        aria-describedby="cancel-booking-dialog-description"
        onKeyDown={handleDialogKeyDown}
        className="cancel-dialog-reveal w-full max-w-md rounded-2xl border border-white/12 bg-[#161C30] p-6 shadow-[0_32px_90px_-24px_rgba(8,11,20,0.96)]"
      >
        <p className="text-xs font-semibold text-[#FB7185]">Confirm Cancellation</p>
        <h3
          id="cancel-booking-dialog-title"
          className="mt-1.5 break-words text-xl font-bold tracking-tight text-[#F8FAFC]"
        >
          Cancel booking #{booking.id}?
        </h3>

        <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#101525] px-4 py-3 text-sm">
          <p className="break-words font-semibold text-[#A78BFA]">{eventTitle}</p>
          <p className="mt-1 text-xs text-[#A3ADC2]">
            Booking #{booking.id} · {formatTicketQuantity(booking.tickets)} ·{' '}
            {formatTicketTotalDisplay(booking.total_price)}
          </p>
          {typeof booking.starts_at === 'string' && booking.starts_at.trim().length > 0 && (
            <p className="mt-1 text-xs text-[#94A3B8]">
              <time dateTime={booking.starts_at}>{formatLocalDateTime(booking.starts_at)}</time>
            </p>
          )}
        </div>

        <p
          id="cancel-booking-dialog-description"
          className="mt-3 text-sm leading-relaxed text-[#A3ADC2]"
        >
          This cancels booking #{booking.id} for {eventTitle} ({formatTicketQuantity(booking.tickets)})
          and releases those seats for other guests. Cancelled tickets are permanently void and cannot
          be restored.
        </p>

        {errorMessage !== null && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={keepButtonRef}
            type="button"
            disabled={isCancelling}
            onClick={onKeepBooking}
            className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Keep booking
          </button>
          <button
            type="button"
            disabled={isCancelling}
            onClick={onConfirmCancellation}
            className="inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-rose-500 active:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:bg-rose-600/55"
          >
            {isCancelling ? 'Cancelling…' : 'Confirm cancellation'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
