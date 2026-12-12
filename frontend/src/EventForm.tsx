import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

export interface EventFormValues {
  eventCode: string
  name: string
  venue: string
  category: string
  startsAtLocal: string
  ticketPrice: string
  seatsAvailable: string
}

export interface EventSubmissionPayload {
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string
  seats_available: number
}

export type EventFormFieldErrors = Partial<Record<keyof EventFormValues, string>>

interface EventFormProps {
  title: string
  eyebrow?: string
  description?: string
  submitLabel: string
  submittingLabel?: string
  initialValues?: Partial<EventFormValues>
  readOnlyFields?: ReadonlyArray<keyof EventFormValues>
  originalStartsAt?: string
  preservedSeatsAvailable?: number
  isSubmitting: boolean
  serverError: string | null
  serverFieldErrors?: EventFormFieldErrors
  onClearServerError?: (fieldKey?: keyof EventFormValues) => void
  onSubmit: (payload: EventSubmissionPayload, values: EventFormValues) => void
  onCancel: () => void
}

interface EventFieldConfig {
  key: keyof EventFormValues
  name: string
  label: string
  type: 'text' | 'datetime-local' | 'number'
  placeholder?: string
  min?: string
  step?: string
  inputMode?: 'decimal' | 'numeric'
  colSpanClass?: string
  readOnlyHint?: string
}

const DEFAULT_VALUES: EventFormValues = {
  eventCode: '',
  name: '',
  venue: '',
  category: '',
  startsAtLocal: '',
  ticketPrice: '',
  seatsAvailable: '',
}

const MAX_TICKET_PRICE_MINOR_UNITS = 9223372036854775807n

const EVENT_FIELDS: ReadonlyArray<EventFieldConfig> = [
  {
    key: 'eventCode',
    name: 'event_code',
    label: 'Event code',
    type: 'text',
    placeholder: 'EVT-INDIE-99',
  },
  {
    key: 'category',
    name: 'category',
    label: 'Category',
    type: 'text',
    placeholder: 'concert',
  },
  {
    key: 'name',
    name: 'name',
    label: 'Event name',
    type: 'text',
    placeholder: 'Deccan Indie Live',
    colSpanClass: 'sm:col-span-2',
  },
  {
    key: 'venue',
    name: 'venue',
    label: 'Venue',
    type: 'text',
    placeholder: 'Shilpakala Vedika',
  },
  {
    key: 'startsAtLocal',
    name: 'starts_at',
    label: 'Start date and time',
    type: 'datetime-local',
  },
  {
    key: 'ticketPrice',
    name: 'ticket_price',
    label: 'Ticket price',
    type: 'number',
    min: '0',
    step: '0.01',
    inputMode: 'decimal',
    placeholder: '249.50',
  },
  {
    key: 'seatsAvailable',
    name: 'seats_available',
    label: 'Available seats',
    type: 'number',
    min: '0',
    step: '1',
    inputMode: 'numeric',
    placeholder: '120',
    readOnlyHint: 'Existing seat availability cannot be changed here.',
  },
]

const INPUT_CLASS_NAME =
  'mt-1.5 block w-full min-w-0 rounded-lg border bg-[#0d0b09] px-3.5 py-2.5 text-base text-[#faf7f2] placeholder:text-stone-500 transition-colors duration-150 focus:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] read-only:cursor-not-allowed read-only:bg-[#0a0908] read-only:text-stone-300 read-only:opacity-75 sm:text-sm'

function parseLocalDateTimeToUtc(
  rawValue: string,
): { isoUtc: string } | { error: string } {
  const trimmed = rawValue.trim()
  if (trimmed.length === 0) {
    return { error: 'Start date and time is required.' }
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed)
  if (match === null) {
    return { error: 'Enter a valid start date and time.' }
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hours = Number(match[4])
  const minutes = Number(match[5])
  const seconds = match[6] !== undefined ? Number(match[6]) : 0

  const parsed = new Date(year, month - 1, day, hours, minutes, seconds, 0)
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day ||
    parsed.getHours() !== hours ||
    parsed.getMinutes() !== minutes ||
    parsed.getSeconds() !== seconds
  ) {
    return { error: 'Enter a valid start date and time.' }
  }

  if (parsed.getTime() <= Date.now()) {
    return { error: 'Start date and time must be in the future.' }
  }

  return { isoUtc: parsed.toISOString() }
}

function resolveUnchangedStartTimeUtc(originalStartsAt: string): { isoUtc: string } | { error: string } {
  const timestamp = Date.parse(originalStartsAt)
  if (Number.isNaN(timestamp)) {
    return { error: 'Enter a valid start date and time.' }
  }

  if (timestamp <= Date.now()) {
    return { error: 'Start date and time must be in the future.' }
  }

  if (/(?:Z|[+-]00:00)$/i.test(originalStartsAt)) {
    return { isoUtc: originalStartsAt }
  }

  return { isoUtc: new Date(timestamp).toISOString() }
}

function parseTicketPrice(rawValue: string): { value: string } | { error: string } {
  const trimmed = rawValue.trim()
  if (trimmed.length === 0) {
    return { error: 'Ticket price is required.' }
  }
  if (trimmed.startsWith('-')) {
    return { error: 'Ticket price must be zero or greater.' }
  }

  const match = /^(?:(\d+)(?:\.(\d*))?|\.(\d+))$/.exec(trimmed)
  if (match === null || (match[1] !== undefined && match[2] === '')) {
    return { error: 'Enter a valid non-negative ticket price with up to two decimal places.' }
  }

  const rawWhole = match[1] ?? '0'
  const fraction = match[2] ?? match[3] ?? ''
  if (fraction.length > 2) {
    return { error: 'Ticket price can have at most two decimal places.' }
  }

  const normalizedWhole = rawWhole.replace(/^0+(?=\d)/, '') || '0'
  const normalizedFraction = fraction.padEnd(2, '0')
  const minorUnits = BigInt(`${normalizedWhole}${normalizedFraction}`)
  if (minorUnits > MAX_TICKET_PRICE_MINOR_UNITS) {
    return { error: 'Ticket price exceeds the maximum supported amount.' }
  }

  return { value: `${normalizedWhole}.${normalizedFraction}` }
}

function parseSeatsAvailable(rawValue: string): { value: number } | { error: string } {
  const trimmed = rawValue.trim()
  if (trimmed.length === 0) {
    return { error: 'Available seats is required.' }
  }
  if (trimmed.startsWith('-')) {
    return { error: 'Available seats must be zero or greater.' }
  }
  if (!/^\d+$/.test(trimmed)) {
    return { error: 'Available seats must be a non-negative whole number.' }
  }

  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed)) {
    return { error: 'Available seats exceeds the maximum supported whole number.' }
  }

  return { value: parsed }
}

function validateAndBuildPayload(
  values: EventFormValues,
  options: {
    preserveOriginalStartsAt: boolean
    originalStartsAt?: string
    preservedSeatsAvailable?: number
  },
): {
  payload?: EventSubmissionPayload
  errors: EventFormFieldErrors
} {
  const errors: EventFormFieldErrors = {}

  const eventCode = values.eventCode.trim()
  if (eventCode.length === 0) {
    errors.eventCode = 'Event code is required.'
  }

  const category = values.category.trim()
  if (category.length === 0) {
    errors.category = 'Category is required.'
  }

  const name = values.name.trim()
  if (name.length === 0) {
    errors.name = 'Event name is required.'
  }

  const venue = values.venue.trim()
  if (venue.length === 0) {
    errors.venue = 'Venue is required.'
  }

  const startsAtResult =
    options.preserveOriginalStartsAt && options.originalStartsAt !== undefined
      ? resolveUnchangedStartTimeUtc(options.originalStartsAt)
      : parseLocalDateTimeToUtc(values.startsAtLocal)
  if ('error' in startsAtResult) {
    errors.startsAtLocal = startsAtResult.error
  }

  const ticketPriceResult = parseTicketPrice(values.ticketPrice)
  if ('error' in ticketPriceResult) {
    errors.ticketPrice = ticketPriceResult.error
  }

  const seatsResult =
    options.preservedSeatsAvailable !== undefined
      ? Number.isSafeInteger(options.preservedSeatsAvailable) &&
        options.preservedSeatsAvailable >= 0
        ? { value: options.preservedSeatsAvailable }
        : { error: 'Available seats must be a non-negative whole number.' }
      : parseSeatsAvailable(values.seatsAvailable)
  if ('error' in seatsResult) {
    errors.seatsAvailable = seatsResult.error
  }

  if (
    Object.keys(errors).length > 0 ||
    'error' in startsAtResult ||
    'error' in ticketPriceResult ||
    'error' in seatsResult
  ) {
    return { errors }
  }

  return {
    errors,
    payload: {
      event_code: eventCode,
      name,
      venue,
      category,
      starts_at: startsAtResult.isoUtc,
      ticket_price: ticketPriceResult.value,
      seats_available: seatsResult.value,
    },
  }
}

export default function EventForm({
  title,
  eyebrow = 'Event Form',
  description,
  submitLabel,
  submittingLabel = 'Saving…',
  initialValues,
  readOnlyFields,
  originalStartsAt,
  preservedSeatsAvailable,
  isSubmitting,
  serverError,
  serverFieldErrors,
  onClearServerError,
  onSubmit,
  onCancel,
}: EventFormProps) {
  const formInstanceId = useId()
  const headingId = `${formInstanceId}-heading`
  const firstInputRef = useRef<HTMLInputElement>(null)

  const initialStartsAtLocal = initialValues?.startsAtLocal ?? DEFAULT_VALUES.startsAtLocal
  const [values, setValues] = useState<EventFormValues>(() => ({
    ...DEFAULT_VALUES,
    ...initialValues,
  }))
  const [hasModifiedStartsAt, setHasModifiedStartsAt] = useState(false)
  const [clientErrors, setClientErrors] = useState<EventFormFieldErrors>({})

  useEffect(() => {
    firstInputRef.current?.focus()
  }, [])

  const readOnlySet = new Set<keyof EventFormValues>(readOnlyFields ?? [])

  function handleFieldChange(fieldKey: keyof EventFormValues, nextValue: string) {
    if (isSubmitting || readOnlySet.has(fieldKey)) {
      return
    }

    if (fieldKey === 'startsAtLocal' && nextValue !== initialStartsAtLocal) {
      setHasModifiedStartsAt(true)
    }

    setValues((prev) => ({
      ...prev,
      [fieldKey]: nextValue,
    }))

    setClientErrors((prev) => {
      if (!(fieldKey in prev)) {
        return prev
      }
      const next = { ...prev }
      delete next[fieldKey]
      return next
    })

    onClearServerError?.(fieldKey)
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) {
      return
    }

    const preserveOriginalStartsAt =
      originalStartsAt !== undefined &&
      !hasModifiedStartsAt &&
      values.startsAtLocal === initialStartsAtLocal

    const result = validateAndBuildPayload(values, {
      preserveOriginalStartsAt,
      originalStartsAt,
      preservedSeatsAvailable,
    })
    setClientErrors(result.errors)

    if (result.payload === undefined) {
      const firstInvalidField = EVENT_FIELDS.find((field) => field.key in result.errors)
      if (firstInvalidField !== undefined) {
        const invalidElement = document.getElementById(
          `${formInstanceId}-${firstInvalidField.key}`,
        )
        invalidElement?.focus()
      }
      return
    }

    onSubmit(result.payload, values)
  }

  const mergedFieldErrors: EventFormFieldErrors = {
    ...serverFieldErrors,
    ...clientErrors,
  }
  const validationMessages = EVENT_FIELDS.map((field) => clientErrors[field.key]).filter(
    (message): message is string => message !== undefined,
  )
  const alertMessage =
    validationMessages.length > 0 ? validationMessages.join(' ') : serverError

  return (
    <div className="admin-form-reveal relative overflow-hidden rounded-2xl border border-amber-500/25 bg-[#12100e] p-5 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-8">
      <div
        aria-hidden="true"
        className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-50"
      />

      <div className="relative z-10 space-y-6">
        <div className="border-b border-amber-500/20 pb-4">
          <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
            {eyebrow}
          </p>
          <h3
            id={headingId}
            className="mt-1 text-xl font-extrabold tracking-tight text-[#faf7f2] sm:text-2xl"
          >
            {title}
          </h3>
          {description !== undefined && (
            <p className="mt-1.5 text-sm leading-relaxed text-stone-300">{description}</p>
          )}
        </div>

        <form noValidate aria-labelledby={headingId} onSubmit={handleFormSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {EVENT_FIELDS.map((field, index) => {
              const inputId = `${formInstanceId}-${field.key}`
              const errorId = `${inputId}-error`
              const hintId = `${inputId}-hint`
              const fieldError = mergedFieldErrors[field.key]
              const hasError = fieldError !== undefined
              const isReadOnlyField = readOnlySet.has(field.key)
              const hasReadOnlyHint = isReadOnlyField && field.readOnlyHint !== undefined

              const describedBy = [hasError ? errorId : null, hasReadOnlyHint ? hintId : null]
                .filter((id): id is string => id !== null)
                .join(' ')

              return (
                <div key={field.key} className={`min-w-0 ${field.colSpanClass ?? ''}`}>
                  <label htmlFor={inputId} className="block text-sm font-medium text-stone-200">
                    {field.label}
                  </label>
                  <input
                    ref={index === 0 ? firstInputRef : undefined}
                    id={inputId}
                    name={field.name}
                    type={field.type}
                    required
                    min={field.min}
                    step={field.step}
                    inputMode={field.inputMode}
                    value={values[field.key]}
                    onChange={(changeEvent) =>
                      handleFieldChange(field.key, changeEvent.target.value)
                    }
                    readOnly={isSubmitting || isReadOnlyField}
                    aria-readonly={isReadOnlyField ? true : undefined}
                    placeholder={field.placeholder}
                    aria-invalid={hasError ? true : undefined}
                    aria-describedby={describedBy.length > 0 ? describedBy : undefined}
                    className={`${INPUT_CLASS_NAME} ${
                      hasError ? 'border-rose-500/70' : 'border-stone-700'
                    }`}
                  />
                  {hasReadOnlyHint && (
                    <p id={hintId} className="mt-1.5 text-xs text-stone-400">
                      {field.readOnlyHint}
                    </p>
                  )}
                  {hasError && (
                    <p id={errorId} className="mt-1.5 text-xs font-medium text-rose-300">
                      {fieldError}
                    </p>
                  )}
                </div>
              )
            })}
          </div>

          {alertMessage !== null && (
            <div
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
              {isSubmitting ? submittingLabel : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
