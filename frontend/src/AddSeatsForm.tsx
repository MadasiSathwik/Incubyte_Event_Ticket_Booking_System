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
    <div className="admin-form-reveal relative overflow-hidden rounded-2xl border border-amber-500/25 bg-[#12100e] p-5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-8">
      <div
        aria-hidden="true"
        className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-50"
      />

      <div className="relative z-10 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-amber-500/20 pb-4">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
              Inventory Increase · {event.event_code}
            </p>
            <h3
              id={headingId}
              className="mt-1 text-xl font-extrabold tracking-tight text-[#faf7f2] sm:text-2xl"
            >
              Add seats for {event.name}
            </h3>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-[#0d0b09] px-4 py-2.5 text-sm">
            <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
              Current availability
            </span>
            <span className="mt-0.5 block font-semibold text-amber-200">
              {formatAvailableSeats(event.seats_available)}
            </span>
          </div>
        </div>

        <form noValidate aria-labelledby={headingId} onSubmit={handleFormSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
            <div className="min-w-0">
              <label htmlFor={inputId} className="block text-sm font-medium text-stone-200">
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
                className={`mt-1.5 block w-full min-w-0 rounded-lg border bg-[#0d0b09] px-3.5 py-2.5 text-base text-[#faf7f2] placeholder:text-stone-500 transition-colors duration-150 focus:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] read-only:opacity-60 sm:text-sm ${
                  hasError ? 'border-rose-500/70' : 'border-stone-700'
                }`}
              />
            </div>

            <div
              aria-live="polite"
              className="rounded-xl border border-amber-500/20 bg-[#0d0b09] px-4 py-3 text-sm"
            >
              <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                Expected availability
              </span>
              {preview !== null ? (
                <p className="mt-1 font-semibold text-emerald-300">
                  {preview.expectedTotalText}{' '}
                  <span className="font-normal text-stone-400">
                    ({event.seats_available} + {preview.seatsToAdd})
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-stone-400">
                  Enter a positive whole number to preview updated seats.
                </p>
              )}
            </div>
          </div>

          {hasError && (
            <div
              id={errorId}
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
            >
              {alertMessage}
            </div>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-amber-500/15 pt-5 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onCancel}
              className="inline-flex w-full items-center justify-center rounded-lg border border-stone-700 bg-transparent px-4 py-2.5 text-sm font-semibold text-stone-200 transition-colors duration-150 hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex w-full items-center justify-center rounded-lg bg-amber-400 px-5 py-2.5 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:bg-amber-400/55 sm:w-auto"
            >
              {isSubmitting ? 'Adding seats…' : 'Add seats'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

