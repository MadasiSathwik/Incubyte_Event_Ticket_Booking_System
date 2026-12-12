import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatIndianDecimalPrice } from './formatting'

interface PriceChangeDialogProps {
  eventName: string
  quantity: number
  previousPrice: string
  updatedPrice: string
  revisedTotal: string
  isSubmitting: boolean
  errorMessage: string | null
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Accessible confirmation modal shown when a booking request hits a 409 price conflict,
 * displaying the previous price, updated price, and revised total before re-submitting.
 */
export default function PriceChangeDialog({
  eventName,
  quantity,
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

  return createPortal(
    <div
      className="cancel-backdrop-reveal fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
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
        className="cancel-dialog-reveal w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#141210] p-6 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)]"
      >
        <p className="text-[11px] font-semibold tracking-[0.22em] text-amber-300 uppercase">
          Price Update Required
        </p>
        <h3
          id="price-change-dialog-title"
          className="mt-1.5 text-xl font-extrabold tracking-tight text-[#faf7f2]"
        >
          Ticket price changed
        </h3>
        <p
          id="price-change-dialog-description"
          className="mt-2 text-sm leading-relaxed text-stone-300"
        >
          The ticket price for <span className="font-semibold text-[#faf7f2]">{eventName}</span>{' '}
          changed before your booking completed. Confirm the updated total for {ticketLabel} to
          continue.
        </p>

        <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-amber-500/20 bg-[#0d0b09] p-4 text-sm">
          <div className="col-span-2 min-w-0">
            <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
              Event
            </dt>
            <dd className="mt-0.5 font-semibold text-[#faf7f2]">{eventName}</dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
              Tickets
            </dt>
            <dd className="mt-0.5 font-medium text-stone-200">{ticketLabel}</dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
              Previous price
            </dt>
            <dd className="mt-0.5 font-mono text-stone-400 line-through">
              <span aria-hidden="true">₹</span>
              {formatIndianDecimalPrice(previousPrice)}
            </dd>
          </div>

          <div className="col-span-2 flex items-baseline justify-between border-t border-amber-500/15 pt-3">
            <dt className="text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
              Updated price
            </dt>
            <dd className="font-mono font-semibold text-amber-200">
              <span aria-hidden="true">₹</span>
              {formatIndianDecimalPrice(updatedPrice)}
            </dd>
          </div>

          <div className="col-span-2 flex items-baseline justify-between border-t border-dashed border-amber-500/20 pt-3">
            <dt className="text-[11px] font-semibold tracking-[0.16em] text-amber-300 uppercase">
              Revised total
            </dt>
            <dd className="font-mono text-lg font-extrabold text-amber-300">
              <span aria-hidden="true">₹</span>
              {formatIndianDecimalPrice(revisedTotal)}
            </dd>
          </div>
        </dl>

        {errorMessage !== null && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-lg border border-stone-700 bg-transparent px-4 py-2 text-sm font-semibold text-stone-200 transition-colors duration-150 hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onConfirm}
            className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] disabled:cursor-not-allowed disabled:bg-amber-400/55"
          >
            {isSubmitting ? 'Confirming…' : 'Confirm new price'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

