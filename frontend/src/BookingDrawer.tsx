import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { getCustomerEventAvailability } from './eventAvailability'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'
import {
  calculateBookingTotalDecimal,
  formatDecimalPrice,
  formatIndianDecimalPrice,
  formatLocalDateTime,
} from './formatting'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

export { hasEventStarted } from './eventAvailability'

export function parseTicketQuantity(rawValue: string, seatsAvailable: number): number | null {
  const trimmed = rawValue.trim()
  if (!/^\d+$/.test(trimmed)) {
    return null
  }
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > seatsAvailable) {
    return null
  }
  return parsed
}

interface BookingDrawerProps {
  event: UpcomingEvent
  nowMs?: number
  quantityInput: string
  isPending: boolean
  errorMessage: string | null
  storageWarning?: boolean
  onQuantityChange: (eventId: number, value: string) => void
  onClose: () => void
  onSubmit: (event: UpcomingEvent) => void
}

/**
 * Full-viewport portal checkout reservation drawer docked on the right with backdrop fade/blur,
 * event photography, scrollable reservation summary, animated totals, and sticky primary CTA.
 */
export default function BookingDrawer({
  event,
  nowMs = Date.now(),
  quantityInput,
  isPending,
  errorMessage,
  storageWarning = false,
  onQuantityChange,
  onClose,
  onSubmit,
}: BookingDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  const preferredSrc = resolveEventArtwork(event.category, {
    eventCode: event.event_code,
    eventName: event.name,
    eventId: event.id,
  })
  const imageSrc = failedSrc === preferredSrc ? FALLBACK_EVENT_ARTWORK : preferredSrc

  const availability = getCustomerEventAvailability(event, nowMs)
  const isActionDisabled = !availability.canBook || isPending

  const validQuantity = !availability.canBook
    ? null
    : parseTicketQuantity(quantityInput, event.seats_available)
  const numericDraft = /^\d+$/.test(quantityInput.trim()) ? Number(quantityInput.trim()) : 1
  const rawUnitPrice = formatDecimalPrice(event.ticket_price)
  const displayUnitPrice = formatIndianDecimalPrice(rawUnitPrice)
  const rawTotal =
    validQuantity !== null ? calculateBookingTotalDecimal(rawUnitPrice, validQuantity) : null
  const displayTotal = rawTotal !== null ? formatIndianDecimalPrice(rawTotal) : null

  const ticketsInputId = `drawer-tickets-${event.id}`

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [event.id])

  useEffect(() => {
    function handleWindowKeyDown(keyboardEvent: KeyboardEvent) {
      if (keyboardEvent.key === 'Escape' && !isPending) {
        keyboardEvent.preventDefault()
        onClose()
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [isPending, onClose])

  function handleDrawerKeyDown(keyboardEvent: ReactKeyboardEvent<HTMLDivElement>) {
    if (keyboardEvent.key !== 'Tab' || drawerRef.current === null) {
      return
    }

    const focusable = Array.from(
      drawerRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )

    if (focusable.length === 0) {
      return
    }

    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement

    if (keyboardEvent.shiftKey && (active === first || !drawerRef.current.contains(active))) {
      keyboardEvent.preventDefault()
      last.focus()
    } else if (!keyboardEvent.shiftKey && active === last) {
      keyboardEvent.preventDefault()
      first.focus()
    }
  }

  function handleStepQuantity(delta: -1 | 1) {
    if (isActionDisabled) {
      return
    }
    const base = Number.isSafeInteger(numericDraft) ? numericDraft : 1
    const next = Math.min(Math.max(1, event.seats_available), Math.max(1, base + delta))
    onQuantityChange(event.id, String(next))
  }

  function handleFormSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    onSubmit(event)
  }

  return createPortal(
    <div
      className="cancel-backdrop-reveal fixed inset-0 z-50 flex justify-end bg-[#080B14]/75 backdrop-blur-sm"
      onClick={(clickEvent) => {
        if (clickEvent.target === clickEvent.currentTarget && !isPending) {
          onClose()
        }
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-drawer-title"
        aria-describedby="booking-drawer-description"
        onKeyDown={handleDrawerKeyDown}
        className="booking-drawer-shell booking-drawer-reveal flex w-full flex-col overflow-hidden border-l border-white/10 bg-[#161C30] shadow-[0_32px_90px_-12px_rgba(8,11,20,0.98)] sm:w-[460px] lg:w-[480px]"
      >
        <div className="relative h-32 shrink-0 overflow-hidden bg-[#080B14] sm:h-36">
          <img
            src={imageSrc}
            alt=""
            onError={() => setFailedSrc(preferredSrc)}
            className="h-full w-full object-cover object-[50%_20%]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161C30] via-[#161C30]/35 to-[#080B14]/55"
          />
          <button
            ref={closeButtonRef}
            type="button"
            disabled={isPending}
            aria-label="Close booking panel"
            onClick={onClose}
            className="absolute top-3.5 right-3.5 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-[#080B14]/82 text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA] hover:text-[#A78BFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
            <div>
              <span className="inline-flex items-center rounded-full border border-[#A78BFA]/35 bg-[#101525] px-2.5 py-0.5 text-xs font-medium text-[#A78BFA] capitalize">
                {event.category}
              </span>
              <h3
                id="booking-drawer-title"
                className="mt-2 text-xl font-bold tracking-tight text-[#F8FAFC] sm:text-2xl"
              >
                Reserve your tickets
              </h3>
              <p
                id="booking-drawer-description"
                className="mt-1 break-words text-base font-semibold text-[#A78BFA]"
              >
                {event.name}
              </p>
            </div>

            <dl className="grid grid-cols-1 gap-3.5 rounded-2xl border border-white/[0.08] bg-[#101525] p-4 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Venue</dt>
                <dd className="mt-1 break-words font-medium text-[#F8FAFC]">{event.venue}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Starts</dt>
                <dd className="mt-1 break-words font-medium text-[#F8FAFC]">
                  <time dateTime={event.starts_at}>{formatLocalDateTime(event.starts_at)}</time>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Ticket price</dt>
                <dd className="mt-1 font-semibold text-[#F8FAFC] tabular-nums">
                  {availability.isFree ? (
                    <span className="text-[#34D399]">Free admission</span>
                  ) : (
                    `₹${displayUnitPrice}`
                  )}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[#94A3B8]">Availability</dt>
                <dd
                  className={`mt-1 font-medium ${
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
                    ? 'Booking Closed'
                    : availability.isScheduled
                      ? 'Coming Soon'
                      : availability.isSoldOut
                        ? 'Sold out'
                        : `${availability.isLimited ? 'Limited · ' : ''}${event.seats_available} ${event.seats_available === 1 ? 'seat' : 'seats'} left`}
                </dd>
              </div>
            </dl>

            <div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={ticketsInputId} className="text-sm font-medium text-[#F8FAFC]">
                  Tickets
                </label>
                <span className="text-xs text-[#94A3B8]">
                  Max {Math.max(1, event.seats_available)}
                </span>
              </div>

              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Decrease tickets"
                  disabled={isActionDisabled || numericDraft <= 1}
                  onClick={() => handleStepQuantity(-1)}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#101525] text-lg font-bold text-[#F8FAFC] transition-all duration-150 hover:border-[#6D4AFF] hover:bg-[#1C2440] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  &minus;
                </button>

                <input
                  id={ticketsInputId}
                  name="tickets"
                  type="number"
                  min={1}
                  max={Math.max(1, event.seats_available)}
                  step={1}
                  inputMode="numeric"
                  value={quantityInput}
                  onChange={(changeEvent) => onQuantityChange(event.id, changeEvent.target.value)}
                  disabled={!availability.canBook}
                  readOnly={isPending}
                  className="block h-11 w-full min-w-0 rounded-xl border border-slate-700/80 bg-[#080B14] px-3 text-center text-base font-bold text-[#F8FAFC] transition-colors duration-150 focus:border-[#6D4AFF] focus:bg-[#101525] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/70 disabled:cursor-not-allowed disabled:opacity-50"
                />

                <button
                  type="button"
                  aria-label="Increase tickets"
                  disabled={isActionDisabled || numericDraft >= event.seats_available}
                  onClick={() => handleStepQuantity(1)}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#101525] text-lg font-bold text-[#F8FAFC] transition-all duration-150 hover:border-[#6D4AFF] hover:bg-[#1C2440] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#101525] px-4 py-3 text-sm text-[#A3ADC2]">
              <span>Price breakdown</span>
              <span key={quantityInput} className="quantity-pop font-medium text-[#F8FAFC] tabular-nums">
                {validQuantity !== null
                  ? availability.isFree
                    ? `${validQuantity} × Free (₹0.00)`
                    : `${validQuantity} × ₹${displayUnitPrice}`
                  : '—'}
              </span>
            </div>

            {!availability.canBook && (
              <p className="text-xs font-medium text-[#A3ADC2]">
                {availability.isStarted
                  ? 'Booking Closed — this event has already started.'
                  : availability.isScheduled
                    ? 'Coming Soon — ticket sales have not opened yet.'
                    : 'Sold out — no seats remaining.'}
              </p>
            )}

            {storageWarning && (
              <p
                role="note"
                className="rounded-xl border border-[#FB923C]/35 bg-[#FB923C]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FED7AA]"
              >
                Browser storage is unavailable in this session. Avoid refreshing until your booking
                is confirmed.
              </p>
            )}

            {errorMessage !== null && (
              <div
                role="alert"
                className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
              >
                {errorMessage}
              </div>
            )}
          </div>

          <div
            data-testid="booking-drawer-footer"
            className="shrink-0 space-y-3 border-t border-white/10 bg-[#101525] px-5 py-4 shadow-[0_-16px_36px_-18px_rgba(8,11,20,0.95)] sm:px-6"
          >
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-xs font-medium text-[#94A3B8]">Total amount</span>
              <span
                key={displayTotal ?? 'empty'}
                className="quantity-pop font-mono text-xl font-extrabold text-[#F8FAFC] tabular-nums"
              >
                {displayTotal !== null ? (
                  <>
                    <span className="text-[#A78BFA]">₹</span>
                    {displayTotal}
                  </>
                ) : (
                  '—'
                )}
              </span>
            </div>

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={isPending}
                onClick={onClose}
                className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-3 text-sm font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isActionDisabled}
                className="btn-primary-gradient inline-flex flex-1 items-center justify-center rounded-xl px-5 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed"
              >
                {isPending
                  ? 'Booking…'
                  : availability.isStarted
                    ? 'Booking Closed'
                    : availability.isScheduled
                      ? 'Not Open Yet'
                      : availability.isSoldOut
                        ? 'Sold Out'
                        : 'Book'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
