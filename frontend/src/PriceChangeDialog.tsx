import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  normalizePurchaseExpectedPrice,
  normalizePurchaseStartsAt,
} from './bookingIdempotency'
import { formatIndianDecimalPrice, formatLocalDateTime } from './formatting'

interface PriceChangeDialogProps {
  eventName: string
  quantity: number
  previousVenue: string
  updatedVenue: string
  previousStartsAt: string
  updatedStartsAt: string
  previousPrice: string
  updatedPrice: string
  revisedTotal: string
  isSubmitting: boolean
  errorMessage: string | null
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Accessible confirmation modal shown when a booking request hits a 409 price or event-details
 * conflict, displaying previous and revised venue, local start time, price, and total before retry.
 */
export default function PriceChangeDialog({
  eventName,
  quantity,
  previousVenue,
  updatedVenue,
  previousStartsAt,
  updatedStartsAt,
  previousPrice,
  updatedPrice,
  revisedTotal,
  isSubmitting,
  errorMessage,
  onCancel,
  onConfirm,
}: PriceChangeDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  useLayoutEffect(() => {
    cancelButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    function handleWindowKeyDown(keyboardEvent: KeyboardEvent) {
      if (keyboardEvent.key === 'Escape' && !isSubmitting) {
        keyboardEvent.preventDefault()
        onCancel()
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [isSubmitting, onCancel])

  function handleDialogKeyDown(keyboardEvent: ReactKeyboardEvent<HTMLDivElement>) {
    if (keyboardEvent.key !== 'Tab' || dialogRef.current === null) {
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

    if (keyboardEvent.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      keyboardEvent.preventDefault()
      last.focus()
    } else if (!keyboardEvent.shiftKey && active === last) {
      keyboardEvent.preventDefault()
      first.focus()
    }
  }

  const ticketLabel = `${quantity} ${quantity === 1 ? 'ticket' : 'tickets'}`
  const venueChanged = previousVenue !== updatedVenue
  const scheduleChanged =
    normalizePurchaseStartsAt(previousStartsAt) !== normalizePurchaseStartsAt(updatedStartsAt)
  const priceChanged =
    normalizePurchaseExpectedPrice(previousPrice) !== normalizePurchaseExpectedPrice(updatedPrice)
  const detailsChanged = venueChanged || scheduleChanged

  const dialogTitle = detailsChanged ? 'Event details changed' : 'Ticket price changed'
  const confirmLabel = isSubmitting
    ? 'Confirming…'
    : detailsChanged
      ? 'Confirm updated details'
      : 'Confirm new price'

  return createPortal(
    <div
      className="cancel-backdrop-reveal fixed inset-0 z-50 flex items-center justify-center bg-[#080B14]/75 p-4 backdrop-blur-sm"
      onClick={(clickEvent) => {
        if (clickEvent.target === clickEvent.currentTarget && !isSubmitting) {
          onCancel()
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="price-change-dialog-title"
        aria-describedby="price-change-dialog-description"
        onKeyDown={handleDialogKeyDown}
        className="cancel-dialog-reveal flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#A78BFA]/30 bg-[#161C30] p-6 shadow-[0_32px_90px_-24px_rgba(8,11,20,0.96)]"
      >
        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <p className="text-xs font-semibold text-[#22D3EE]">
            {detailsChanged ? 'Event Update Required' : 'Price Update Required'}
          </p>
          <h3
            id="price-change-dialog-title"
            className="mt-1.5 text-xl font-bold tracking-tight text-[#F8FAFC]"
          >
            {dialogTitle}
          </h3>
          <p
            id="price-change-dialog-description"
            className="mt-2 text-sm leading-relaxed text-[#A3ADC2]"
          >
            {detailsChanged && priceChanged ? (
              <>
                The venue, schedule, or ticket price for{' '}
                <span className="font-semibold text-[#F8FAFC]">{eventName}</span> changed before
                your booking completed. Review the updated details and total for {ticketLabel}{' '}
                before confirming.
              </>
            ) : detailsChanged ? (
              <>
                The event details for{' '}
                <span className="font-semibold text-[#F8FAFC]">{eventName}</span> changed before
                your booking completed. Review the updated details for {ticketLabel} before
                confirming.
              </>
            ) : (
              <>
                The ticket price for{' '}
                <span className="font-semibold text-[#F8FAFC]">{eventName}</span> changed before
                your booking completed. Confirm the updated total for {ticketLabel} to continue.
              </>
            )}
          </p>

          <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-white/[0.08] bg-[#101525] p-4 text-sm sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs font-medium text-[#94A3B8]">Event</dt>
              <dd className="mt-0.5 break-words font-semibold text-[#F8FAFC]">{eventName}</dd>
            </div>

            <div>
              <dt className="text-xs font-medium text-[#94A3B8]">Tickets</dt>
              <dd className="mt-0.5 font-medium text-[#F8FAFC]">{ticketLabel}</dd>
            </div>

            {venueChanged ? (
              <>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-[#94A3B8]">Previous venue</dt>
                  <dd className="mt-0.5 break-words text-[#94A3B8] line-through">
                    {previousVenue}
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-xs font-medium text-[#94A3B8]">Revised venue</dt>
                  <dd className="mt-0.5 break-words font-semibold text-[#A78BFA]">
                    {updatedVenue}
                  </dd>
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Venue</dt>
                <dd className="mt-0.5 break-words font-medium text-[#F8FAFC]">{updatedVenue}</dd>
              </div>
            )}

            {scheduleChanged ? (
              <>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-xs font-medium text-[#94A3B8]">Previous start time</dt>
                  <dd className="mt-0.5 break-words text-[#94A3B8] line-through">
                    <time dateTime={previousStartsAt}>
                      {formatLocalDateTime(previousStartsAt)}
                    </time>
                  </dd>
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <dt className="text-xs font-medium text-[#94A3B8]">Revised start time</dt>
                  <dd className="mt-0.5 break-words font-semibold text-[#A78BFA]">
                    <time dateTime={updatedStartsAt}>{formatLocalDateTime(updatedStartsAt)}</time>
                  </dd>
                </div>
              </>
            ) : (
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-xs font-medium text-[#94A3B8]">Starts</dt>
                <dd className="mt-0.5 break-words font-medium text-[#F8FAFC]">
                  <time dateTime={updatedStartsAt}>{formatLocalDateTime(updatedStartsAt)}</time>
                </dd>
              </div>
            )}

            {priceChanged ? (
              <>
                <div>
                  <dt className="text-xs font-medium text-[#94A3B8]">Previous price</dt>
                  <dd className="mt-0.5 font-mono text-[#94A3B8] line-through tabular-nums">
                    <span aria-hidden="true">₹</span>
                    {formatIndianDecimalPrice(previousPrice)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between border-t border-white/[0.08] pt-3 sm:col-span-2">
                  <dt className="text-xs font-medium text-[#94A3B8]">Updated price</dt>
                  <dd className="font-mono font-semibold text-[#A78BFA] tabular-nums">
                    <span aria-hidden="true">₹</span>
                    {formatIndianDecimalPrice(updatedPrice)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between border-t border-dashed border-white/15 pt-3 sm:col-span-2">
                  <dt className="text-xs font-semibold text-[#22D3EE]">Revised total</dt>
                  <dd className="font-mono text-lg font-extrabold text-[#F8FAFC] tabular-nums">
                    <span aria-hidden="true" className="text-[#A78BFA]">
                      ₹
                    </span>
                    {formatIndianDecimalPrice(revisedTotal)}
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-baseline justify-between border-t border-white/[0.08] pt-3 sm:col-span-2">
                  <dt className="text-xs font-medium text-[#94A3B8]">Ticket price</dt>
                  <dd className="font-mono font-semibold text-[#F8FAFC] tabular-nums">
                    <span aria-hidden="true">₹</span>
                    {formatIndianDecimalPrice(updatedPrice)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between border-t border-dashed border-white/15 pt-3 sm:col-span-2">
                  <dt className="text-xs font-semibold text-[#22D3EE]">Total amount</dt>
                  <dd className="font-mono text-lg font-extrabold text-[#F8FAFC] tabular-nums">
                    <span aria-hidden="true" className="text-[#A78BFA]">
                      ₹
                    </span>
                    {formatIndianDecimalPrice(revisedTotal)}
                  </dd>
                </div>
              </>
            )}
          </dl>

          {errorMessage !== null && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
            >
              {errorMessage}
            </div>
          )}
        </div>

        <div className="mt-6 flex shrink-0 flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2 text-sm font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="btn-primary-gradient inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
