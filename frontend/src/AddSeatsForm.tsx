import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { formatAvailableSeats, type UpcomingEvent } from './UpcomingEventsDashboard'

interface AddSeatsFormProps {
  event: UpcomingEvent
  isSubmitting: boolean
  serverError: string | null
  onClearServerError?: () => void
  onSubmit: (seatsToAdd: number) => void
  onCancel: () => void
}

function parseAdditionalSeats(rawValue: string): { value: number } | { error: string } {
  const trimmed = rawValue.trim()
  if (trimmed.length === 0) {
    return { error: 'Additional seats is required.' }
  }

  if (trimmed.startsWith('-')) {
    return { error: 'Additional seats must be a positive whole number.' }
  }

  if (!/^\d+$/.test(trimmed)) {
    return { error: 'Additional seats must be a positive whole number.' }
  }

  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed)) {
    return { error: 'Additional seats exceeds the maximum supported whole number.' }
  }

  if (parsed <= 0) {
    return { error: 'Additional seats must be at least 1.' }
  }

  return { value: parsed }
}

function tryPreviewSeatAddition(
  rawValue: string,
  currentSeats: number,
): { seatsToAdd: number; expectedTotalText: string } | null {
  const result = parseAdditionalSeats(rawValue)
  if ('error' in result) {
    return null
  }

  const combinedBigInt = BigInt(currentSeats) + BigInt(result.value)
  return {
    seatsToAdd: result.value,
    expectedTotalText: `${combinedBigInt.toString()} seats available`,
  }
}

export default function AddSeatsForm({
  event,
  isSubmitting,
  serverError,
  onClearServerError,
  onSubmit,
  onCancel,
}: AddSeatsFormProps) {
  const formInstanceId = useId()
  const headingId = `${formInstanceId}-heading`
  const inputId = `${formInstanceId}-additional-seats`
  const errorId = `${inputId}-error`
  const inputRef = useRef<HTMLInputElement>(null)

  const [seatsInput, setSeatsInput] = useState('')
  const [clientError, setClientError] = useState<string | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  function handleSeatsChange(nextValue: string) {
    if (isSubmitting) {
      return
    }
    setSeatsInput(nextValue)
    if (clientError !== null) {
      setClientError(null)
    }
    onClearServerError?.()
  }

  function handleFormSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (isSubmitting) {
      return
    }

    const result = parseAdditionalSeats(seatsInput)
    if ('error' in result) {
      setClientError(result.error)
      inputRef.current?.focus()
      return
    }

    setClientError(null)
    onSubmit(result.value)
  }

  const preview = tryPreviewSeatAddition(seatsInput, event.seats_available)
  const alertMessage = clientError ?? serverError
  const hasError = alertMessage !== null

  return (
    <div className="admin-form-reveal relative overflow-hidden rounded-2xl border border-white/10 bg-[#161C30] p-5 shadow-[0_24px_64px_-24px_rgba(8,11,20,0.92)] sm:p-8">
      <div
        aria-hidden="true"
        className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-45"
      />

      <div className="relative z-10 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#22D3EE]">
              Inventory Increase · <span className="font-mono text-[#A78BFA]">{event.event_code}</span>
            </p>
            <h3
              id={headingId}
              className="mt-1 text-xl font-bold tracking-tight text-[#F8FAFC] sm:text-2xl"
            >
              Add seats for {event.name}
            </h3>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#101525] px-4 py-2.5 text-sm">
            <span className="block text-xs font-medium text-[#94A3B8]">Current availability</span>
            <span className="mt-0.5 block font-semibold text-[#A78BFA]">
              {formatAvailableSeats(event.seats_available)}
            </span>
          </div>
        </div>

        <form noValidate aria-labelledby={headingId} onSubmit={handleFormSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/[0.06] bg-[#101525]/70 p-4 sm:grid-cols-2 sm:items-end sm:p-5">
            <div className="min-w-0">
              <label htmlFor={inputId} className="block text-sm font-medium text-[#F8FAFC]">
                Additional seats
              </label>
              <input
                ref={inputRef}
                id={inputId}
                name="seats"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                required
                placeholder="5"
                value={seatsInput}
                onChange={(changeEvent) => handleSeatsChange(changeEvent.target.value)}
                readOnly={isSubmitting}
                aria-invalid={hasError ? true : undefined}
                aria-describedby={hasError ? errorId : undefined}
                className={`mt-1.5 block w-full min-w-0 rounded-xl border bg-[#080B14]/85 px-3.5 py-2.5 text-base text-[#F8FAFC] placeholder:text-[#94A3B8]/65 transition-[border-color,box-shadow,background-color] duration-150 focus:border-[#6D4AFF] focus:bg-[#101525] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] read-only:opacity-60 sm:text-sm ${
                  hasError ? 'border-[#FB7185]/70' : 'border-slate-700/80 hover:border-slate-500/80'
                }`}
              />
            </div>

            <div
              aria-live="polite"
              className="rounded-xl border border-white/[0.08] bg-[#080B14]/75 px-4 py-3 text-sm"
            >
              <span className="block text-xs font-medium text-[#94A3B8]">Expected availability</span>
              {preview !== null ? (
                <p className="mt-1 font-semibold text-[#34D399]">
                  {preview.expectedTotalText}{' '}
                  <span className="font-normal text-[#A3ADC2]">
                    ({event.seats_available} + {preview.seatsToAdd})
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-[#A3ADC2]">
                  Enter a positive whole number to preview updated seats.
                </p>
              )}
            </div>
          </div>

          {hasError && (
            <div
              id={errorId}
              role="alert"
              className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
            >
              {alertMessage}
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-white/[0.08] pt-5 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onCancel}
              className="inline-flex w-full items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary-gradient inline-flex w-full items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed sm:w-auto"
            >
              {isSubmitting ? 'Adding seats…' : 'Add seats'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

