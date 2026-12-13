import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef } from 'react'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

interface DeleteEventDialogProps {
  event: UpcomingEvent
  isDeleting: boolean
  errorMessage: string | null
  onCancel: () => void
  onConfirmDeletion: () => void
}

export default function DeleteEventDialog({
  event,
  isDeleting,
  errorMessage,
  onCancel,
  onConfirmDeletion,
}: DeleteEventDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelButtonRef.current?.focus()
  }, [event.id])

  useEffect(() => {
    function handleWindowKeyDown(keyboardEvent: KeyboardEvent) {
      if (keyboardEvent.key === 'Escape' && !isDeleting) {
        keyboardEvent.preventDefault()
        onCancel()
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
    }
  }, [isDeleting, onCancel])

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

  return (
    <div
      className="cancel-backdrop-reveal fixed inset-0 z-50 flex items-center justify-center bg-[#080B14]/75 p-4 backdrop-blur-sm"
      onClick={(clickEvent) => {
        if (clickEvent.target === clickEvent.currentTarget && !isDeleting) {
          onCancel()
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-event-dialog-title"
        aria-describedby="delete-event-dialog-description"
        onKeyDown={handleDialogKeyDown}
        className="cancel-dialog-reveal w-full max-w-md rounded-2xl border border-[#FB7185]/35 bg-[#161C30] p-6 shadow-[0_32px_90px_-24px_rgba(8,11,20,0.96)]"
      >
        <p className="text-xs font-semibold text-[#FB7185]">
          Permanent Deletion · <span className="font-mono text-[#A78BFA]">{event.event_code}</span>
        </p>
        <h3
          id="delete-event-dialog-title"
          className="mt-1.5 break-words text-xl font-bold tracking-tight text-[#F8FAFC]"
        >
          Delete &ldquo;{event.name}&rdquo;?
        </h3>
        <p
          id="delete-event-dialog-description"
          className="mt-2 text-sm leading-relaxed text-[#A3ADC2]"
        >
          This action is permanent and cannot be undone. {event.name} ({event.event_code}) will be
          permanently removed from the schedule.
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
            ref={cancelButtonRef}
            type="button"
            disabled={isDeleting}
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2 text-sm font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onConfirmDeletion}
            className="inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors duration-150 hover:bg-rose-500 active:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB7185] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:bg-rose-600/55"
          >
            {isDeleting ? 'Deleting…' : 'Confirm deletion'}
          </button>
        </div>
      </div>
    </div>
  )
}

