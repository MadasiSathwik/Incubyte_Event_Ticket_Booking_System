import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

export type TicketReleaseMode = 'immediate' | 'scheduled'

export interface EventFormValues {
  eventCode: string
  name: string
  venue: string
  category: string
  startsAtLocal: string
  ticketPrice: string
  seatsAvailable: string
  releaseMode: TicketReleaseMode
  bookingOpensAtLocal: string
}

export interface EventSubmissionPayload {
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string
  seats_available: number
  booking_opens_at?: string | null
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
  originalBookingOpensAt?: string | null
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
  releaseMode: 'immediate',
  bookingOpensAtLocal: '',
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
  options: {
    requiredMessage: string
    invalidMessage: string
    requireFuture?: boolean
    futureMessage?: string
  },
): { isoUtc: string; timestampMs: number } | { error: string } {
  const trimmed = rawValue.trim()
  if (trimmed.length === 0) {
    return { error: options.requiredMessage }
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed)
  if (match === null) {
    return { error: options.invalidMessage }
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hours = Number(match[4])
  const minutes = Number(match[5])
  const seconds = match[6] !== undefined ? Number(match[6]) : 0

  const parsed = new Date(year, month - 1, day, hours, minutes, seconds, 0)
  const timestampMs = parsed.getTime()
  if (
    Number.isNaN(timestampMs) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day ||
    parsed.getHours() !== hours ||
    parsed.getMinutes() !== minutes ||
    parsed.getSeconds() !== seconds
  ) {
    return { error: options.invalidMessage }
  }

  if (options.requireFuture && timestampMs <= Date.now()) {
    return { error: options.futureMessage ?? options.invalidMessage }
  }

  return { isoUtc: parsed.toISOString(), timestampMs }
}

function resolveUnchangedTimestampUtc(
  originalIso: string,
  options: {
    invalidMessage: string
    requireFuture?: boolean
    futureMessage?: string
  },
): { isoUtc: string; timestampMs: number } | { error: string } {
  const timestampMs = Date.parse(originalIso)
  if (Number.isNaN(timestampMs)) {
    return { error: options.invalidMessage }
  }

  if (options.requireFuture && timestampMs <= Date.now()) {
    return { error: options.futureMessage ?? options.invalidMessage }
  }

  if (/(?:Z|[+-]00:00)$/i.test(originalIso)) {
    return { isoUtc: originalIso, timestampMs }
  }

  return { isoUtc: new Date(timestampMs).toISOString(), timestampMs }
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
    isEdit: boolean
    preserveOriginalStartsAt: boolean
    originalStartsAt?: string
    preserveOriginalBookingOpensAt: boolean
    originalBookingOpensAt?: string | null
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
      ? resolveUnchangedTimestampUtc(options.originalStartsAt, {
          invalidMessage: 'Enter a valid start date and time.',
          requireFuture: true,
          futureMessage: 'Start date and time must be in the future.',
        })
      : parseLocalDateTimeToUtc(values.startsAtLocal, {
          requiredMessage: 'Start date and time is required.',
          invalidMessage: 'Enter a valid start date and time.',
          requireFuture: true,
          futureMessage: 'Start date and time must be in the future.',
        })
  if ('error' in startsAtResult) {
    errors.startsAtLocal = startsAtResult.error
  }

  let resolvedBookingOpensAt: string | null | undefined = undefined
  if (values.releaseMode === 'scheduled') {
    const releaseResult =
      options.preserveOriginalBookingOpensAt &&
      options.originalBookingOpensAt !== undefined &&
      options.originalBookingOpensAt !== null
        ? resolveUnchangedTimestampUtc(options.originalBookingOpensAt, {
            invalidMessage: 'Enter a valid release date and time.',
          })
        : parseLocalDateTimeToUtc(values.bookingOpensAtLocal, {
            requiredMessage: 'Release date and time is required when scheduling a ticket release.',
            invalidMessage: 'Enter a valid release date and time.',
          })

    if ('error' in releaseResult) {
      errors.bookingOpensAtLocal = releaseResult.error
    } else if (
      !('error' in startsAtResult) &&
      releaseResult.timestampMs >= startsAtResult.timestampMs
    ) {
      errors.bookingOpensAtLocal =
        'Release date and time must be earlier than the event start date and time.'
    } else if (!options.preserveOriginalBookingOpensAt) {
      resolvedBookingOpensAt = releaseResult.isoUtc
    }
  } else if (
    options.isEdit &&
    options.originalBookingOpensAt !== undefined &&
    options.originalBookingOpensAt !== null
  ) {
    resolvedBookingOpensAt = null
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

  const payload: EventSubmissionPayload = {
    event_code: eventCode,
    name,
    venue,
    category,
    starts_at: startsAtResult.isoUtc,
    ticket_price: ticketPriceResult.value,
    seats_available: seatsResult.value,
  }
  if (resolvedBookingOpensAt !== undefined) {
    payload.booking_opens_at = resolvedBookingOpensAt
  }

  return {
    errors,
    payload,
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
  originalBookingOpensAt,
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
  const initialReleaseMode = initialValues?.releaseMode ?? DEFAULT_VALUES.releaseMode
  const initialBookingOpensAtLocal =
    initialValues?.bookingOpensAtLocal ?? DEFAULT_VALUES.bookingOpensAtLocal

  const [values, setValues] = useState<EventFormValues>(() => ({
    ...DEFAULT_VALUES,
    ...initialValues,
  }))
  const [hasModifiedStartsAt, setHasModifiedStartsAt] = useState(false)
  const [hasModifiedReleaseTime, setHasModifiedReleaseTime] = useState(false)
  const [clientErrors, setClientErrors] = useState<EventFormFieldErrors>({})

  useEffect(() => {
    firstInputRef.current?.focus()
  }, [])

  const readOnlySet = new Set<keyof EventFormValues>(readOnlyFields ?? [])

  function clearFieldErrors(keys: ReadonlyArray<keyof EventFormValues>) {
    setClientErrors((prev) => {
      let changed = false
      const next = { ...prev }
      for (const key of keys) {
        if (key in next) {
          delete next[key]
          changed = true
        }
      }
      return changed ? next : prev
    })
    for (const key of keys) {
      onClearServerError?.(key)
    }
  }

  function handleFieldChange(fieldKey: keyof EventFormValues, nextValue: string) {
    if (isSubmitting || readOnlySet.has(fieldKey)) {
      return
    }

    if (fieldKey === 'startsAtLocal' && nextValue !== initialStartsAtLocal) {
      setHasModifiedStartsAt(true)
    }
    if (fieldKey === 'bookingOpensAtLocal' && nextValue !== initialBookingOpensAtLocal) {
      setHasModifiedReleaseTime(true)
    }

    setValues((prev) => ({
      ...prev,
      [fieldKey]: nextValue,
    }))

    clearFieldErrors([fieldKey])
  }

  function handleReleaseModeChange(nextMode: TicketReleaseMode) {
    if (isSubmitting) {
      return
    }

    setValues((prev) => ({
      ...prev,
      releaseMode: nextMode,
    }))

    clearFieldErrors(['releaseMode', 'bookingOpensAtLocal'])
  }

  const orderedErrorKeys: ReadonlyArray<keyof EventFormValues> = [
    ...EVENT_FIELDS.map((field) => field.key),
    'releaseMode',
    'bookingOpensAtLocal',
  ]

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) {
      return
    }

    const isEdit = originalStartsAt !== undefined
    const preserveOriginalStartsAt =
      originalStartsAt !== undefined &&
      !hasModifiedStartsAt &&
      values.startsAtLocal === initialStartsAtLocal

    const preserveOriginalBookingOpensAt =
      isEdit &&
      initialReleaseMode === 'scheduled' &&
      values.releaseMode === 'scheduled' &&
      originalBookingOpensAt !== undefined &&
      originalBookingOpensAt !== null &&
      !hasModifiedReleaseTime &&
      values.bookingOpensAtLocal === initialBookingOpensAtLocal

    const result = validateAndBuildPayload(values, {
      isEdit,
      preserveOriginalStartsAt,
      originalStartsAt,
      preserveOriginalBookingOpensAt,
      originalBookingOpensAt,
      preservedSeatsAvailable,
    })
    setClientErrors(result.errors)

    if (result.payload === undefined) {
      const firstInvalidKey = orderedErrorKeys.find((key) => key in result.errors)
      if (firstInvalidKey !== undefined) {
        const elementId =
          firstInvalidKey === 'releaseMode'
            ? `${formInstanceId}-releaseMode-${values.releaseMode}`
            : `${formInstanceId}-${firstInvalidKey}`
        document.getElementById(elementId)?.focus()
      }
      return
    }

    onSubmit(result.payload, values)
  }

  const mergedFieldErrors: EventFormFieldErrors = {
    ...serverFieldErrors,
    ...clientErrors,
  }
  const validationMessages = orderedErrorKeys
    .map((key) => clientErrors[key])
    .filter((message): message is string => message !== undefined)
  const alertMessage =
    validationMessages.length > 0 ? validationMessages.join(' ') : serverError

  const immediateRadioId = `${formInstanceId}-releaseMode-immediate`
  const scheduledRadioId = `${formInstanceId}-releaseMode-scheduled`
  const immediateHintId = `${immediateRadioId}-hint`
  const scheduledHintId = `${scheduledRadioId}-hint`
  const releaseInputId = `${formInstanceId}-bookingOpensAtLocal`
  const releaseHintId = `${releaseInputId}-hint`
  const releaseErrorId = `${releaseInputId}-error`
  const releaseInputError = mergedFieldErrors.bookingOpensAtLocal
  const hasReleaseInputError = releaseInputError !== undefined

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

          <fieldset className="space-y-4 rounded-xl border border-amber-500/20 bg-[#0d0b09]/70 p-4 sm:p-5">
            <legend className="px-1.5 text-sm font-semibold tracking-wide text-amber-200">
              Ticket release
            </legend>
            <p className="text-xs leading-relaxed text-stone-400">
              Choose whether customers can book tickets immediately upon publishing or wait until a
              scheduled local release time (saved in UTC).
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div
                className={`rounded-xl border p-3.5 transition-colors duration-150 motion-reduce:transition-none ${
                  values.releaseMode === 'immediate'
                    ? 'border-amber-400/65 bg-amber-400/10'
                    : 'border-stone-700/80 bg-[#0d0b09] hover:border-stone-500'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    id={immediateRadioId}
                    name={`${formInstanceId}-releaseMode`}
                    type="radio"
                    value="immediate"
                    checked={values.releaseMode === 'immediate'}
                    disabled={isSubmitting}
                    aria-describedby={immediateHintId}
                    onChange={() => handleReleaseModeChange('immediate')}
                    className="mt-1 h-4 w-4 shrink-0 border-stone-600 bg-[#0d0b09] text-amber-400 accent-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0b09]"
                  />
                  <div className="min-w-0">
                    <label
                      htmlFor={immediateRadioId}
                      className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[#faf7f2]"
                    >
                      <svg
                        viewBox="0 0 20 20"
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        aria-hidden="true"
                        className="shrink-0 text-amber-300"
                      >
                        <path
                          d="M11.5 2.5 4.5 11h5l-1 6.5 7-8.5h-5l1-6.5Z"
                          strokeLinejoin="round"
                        />
                      </svg>
                      Release immediately
                    </label>
                    <p id={immediateHintId} className="mt-1 text-xs text-stone-400">
                      Customers can start booking right away as soon as seats are available.
                    </p>
                  </div>
                </div>
              </div>

              <div
                className={`rounded-xl border p-3.5 transition-colors duration-150 motion-reduce:transition-none ${
                  values.releaseMode === 'scheduled'
                    ? 'border-amber-400/65 bg-amber-400/10'
                    : 'border-stone-700/80 bg-[#0d0b09] hover:border-stone-500'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    id={scheduledRadioId}
                    name={`${formInstanceId}-releaseMode`}
                    type="radio"
                    value="scheduled"
                    checked={values.releaseMode === 'scheduled'}
                    disabled={isSubmitting}
                    aria-describedby={scheduledHintId}
                    onChange={() => handleReleaseModeChange('scheduled')}
                    className="mt-1 h-4 w-4 shrink-0 border-stone-600 bg-[#0d0b09] text-amber-400 accent-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0b09]"
                  />
                  <div className="min-w-0">
                    <label
                      htmlFor={scheduledRadioId}
                      className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-[#faf7f2]"
                    >
                      <svg
                        viewBox="0 0 20 20"
                        width="15"
                        height="15"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        aria-hidden="true"
                        className="shrink-0 text-amber-300"
                      >
                        <circle cx="10" cy="10" r="7.25" />
                        <path d="M10 6v4l2.75 1.75" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Schedule release
                    </label>
                    <p id={scheduledHintId} className="mt-1 text-xs text-stone-400">
                      Event stays discoverable while ticket bookings remain locked until the chosen
                      release time.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {values.releaseMode === 'scheduled' && (
              <div className="min-w-0 border-t border-amber-500/15 pt-4">
                <label htmlFor={releaseInputId} className="block text-sm font-medium text-stone-200">
                  Release date and time
                </label>
                <input
                  id={releaseInputId}
                  name="booking_opens_at"
                  type="datetime-local"
                  required
                  value={values.bookingOpensAtLocal}
                  onChange={(changeEvent) =>
                    handleFieldChange('bookingOpensAtLocal', changeEvent.target.value)
                  }
                  readOnly={isSubmitting}
                  aria-invalid={hasReleaseInputError ? true : undefined}
                  aria-describedby={
                    hasReleaseInputError ? `${releaseErrorId} ${releaseHintId}` : releaseHintId
                  }
                  className={`${INPUT_CLASS_NAME} ${
                    hasReleaseInputError ? 'border-rose-500/70' : 'border-stone-700'
                  }`}
                />
                <p id={releaseHintId} className="mt-1.5 text-xs text-stone-400">
                  Booking opens automatically at this time and must be earlier than the event start
                  time.
                </p>
                {hasReleaseInputError && (
                  <p id={releaseErrorId} className="mt-1.5 text-xs font-medium text-rose-300">
                    {releaseInputError}
                  </p>
                )}
              </div>
            )}
          </fieldset>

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
