import { useEffect, useRef, useState } from 'react'
import AdminEventList, { type AdminEventRefreshRequest } from './AdminEventList'
import EventForm, {
  type EventFormFieldErrors,
  type EventFormValues,
  type EventSubmissionPayload,
} from './EventForm'
import { formatDecimalPrice, formatLocalDateTime } from './formatting'

interface AdminPortalProps {
  accessToken: string
  adminEmail: string | null
  onUnauthorized: () => void
  onBackToEvents: () => void
}

interface CreatedEventConfirmation {
  id: number | null
  eventCode: string
  name: string
  venue: string
  category: string
  startsAt: string
  ticketPrice: string
  seatsAvailable: number
}

interface CreateEventApiResponse {
  id?: unknown
  event_code?: unknown
  detail?: unknown
}

const API_FIELD_MAP: Record<string, { key: keyof EventFormValues; label: string }> = {
  event_code: { key: 'eventCode', label: 'Event code' },
  name: { key: 'name', label: 'Event name' },
  venue: { key: 'venue', label: 'Venue' },
  category: { key: 'category', label: 'Category' },
  starts_at: { key: 'startsAtLocal', label: 'Start date and time' },
  ticket_price: { key: 'ticketPrice', label: 'Ticket price' },
  seats_available: { key: 'seatsAvailable', label: 'Available seats' },
}

function parseApiErrorDetail(payload: CreateEventApiResponse | null): {
  summary: string | null
  fieldErrors: EventFormFieldErrors
} {
  if (payload === null) {
    return { summary: null, fieldErrors: {} }
  }

  if (typeof payload.detail === 'string') {
    const trimmed = payload.detail.trim()
    return {
      summary: trimmed.length > 0 ? trimmed : null,
      fieldErrors: {},
    }
  }

  if (!Array.isArray(payload.detail)) {
    return { summary: null, fieldErrors: {} }
  }

  const messages: string[] = []
  const fieldErrors: EventFormFieldErrors = {}

  for (const item of payload.detail) {
    if (typeof item !== 'object' || item === null) {
      continue
    }
    const candidate = item as { loc?: unknown; msg?: unknown }
    const msg = typeof candidate.msg === 'string' ? candidate.msg.trim() : ''
    if (msg.length === 0) {
      continue
    }

    let mappedField: { key: keyof EventFormValues; label: string } | undefined
    if (Array.isArray(candidate.loc)) {
      for (let index = candidate.loc.length - 1; index >= 0; index -= 1) {
        const segment = candidate.loc[index]
        if (typeof segment === 'string' && segment in API_FIELD_MAP) {
          mappedField = API_FIELD_MAP[segment]
          break
        }
      }
    }

    if (mappedField !== undefined) {
      if (!(mappedField.key in fieldErrors)) {
        fieldErrors[mappedField.key] = msg
      }
      messages.push(`${mappedField.label}: ${msg}`)
    } else {
      messages.push(msg)
    }
  }

  return {
    summary: messages.length > 0 ? messages.join(' ') : null,
    fieldErrors,
  }
}

export default function AdminPortal({
  accessToken,
  adminEmail,
  onUnauthorized,
  onBackToEvents,
}: AdminPortalProps) {
  const [isCreateFormOpen, setIsCreateFormOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [serverFieldErrors, setServerFieldErrors] = useState<EventFormFieldErrors>({})
  const [createdConfirmation, setCreatedConfirmation] =
    useState<CreatedEventConfirmation | null>(null)
  const [eventListRefresh, setEventListRefresh] = useState<AdminEventRefreshRequest>({
    attempt: 0,
    silent: false,
  })

  const submitInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const submitAbortRef = useRef<AbortController | null>(null)
  const createButtonRef = useRef<HTMLButtonElement>(null)
  const confirmationRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      submitAbortRef.current?.abort()
    }
  }, [])

  function handleOpenCreateForm() {
    if (submitInFlightRef.current) {
      return
    }
    setSubmitError(null)
    setServerFieldErrors({})
    setCreatedConfirmation(null)
    setIsCreateFormOpen(true)
  }

  function handleCancelCreateForm() {
    if (submitInFlightRef.current) {
      return
    }
    setIsCreateFormOpen(false)
    setSubmitError(null)
    setServerFieldErrors({})
    queueMicrotask(() => {
      createButtonRef.current?.focus()
    })
  }

  function handleClearServerError(fieldKey?: keyof EventFormValues) {
    if (submitError !== null) {
      setSubmitError(null)
    }
    if (fieldKey !== undefined && fieldKey in serverFieldErrors) {
      setServerFieldErrors((prev) => {
        const next = { ...prev }
        delete next[fieldKey]
        return next
      })
    }
  }

  async function handleCreateSubmit(payload: EventSubmissionPayload) {
    if (submitInFlightRef.current) {
      return
    }

    const controller = new AbortController()
    submitAbortRef.current = controller
    submitInFlightRef.current = true
    setIsSubmitting(true)
    setSubmitError(null)
    setServerFieldErrors({})

    try {
      const response = await fetch('/api/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })

      if (!isMountedRef.current || controller.signal.aborted) {
        return
      }

      if (response.status === 401) {
        onUnauthorized()
        return
      }

      let apiBody: CreateEventApiResponse | null = null
      try {
        apiBody = (await response.json()) as CreateEventApiResponse
      } catch {
        apiBody = null
      }

      if (!isMountedRef.current || controller.signal.aborted) {
        return
      }

      const parsedError = parseApiErrorDetail(apiBody)

      if (response.status === 403) {
        setSubmitError(
          parsedError.summary !== null
            ? `${parsedError.summary}. Only administrators can create events.`
            : 'Admin access required. Only administrators can create events.',
        )
        return
      }

      if (response.status === 409) {
        setServerFieldErrors({ eventCode: 'Use a unique event code.' })
        setSubmitError(
          parsedError.summary !== null
            ? `${parsedError.summary}. Choose a different event code and try again.`
            : 'An event with this event code already exists. Choose a different event code and try again.',
        )
        return
      }

      if (response.status === 400 || response.status === 422) {
        setServerFieldErrors(parsedError.fieldErrors)
        setSubmitError(
          parsedError.summary ?? 'Please review the event fields and fix any validation errors.',
        )
        return
      }

      if (response.status !== 201 && !response.ok) {
        setSubmitError('Unable to create this event right now. Please try again.')
        return
      }

      const confirmedCode =
        typeof apiBody?.event_code === 'string' && apiBody.event_code.trim().length > 0
          ? apiBody.event_code
          : payload.event_code
      const confirmedId = typeof apiBody?.id === 'number' ? apiBody.id : null

      setIsCreateFormOpen(false)
      setSubmitError(null)
      setServerFieldErrors({})
      setCreatedConfirmation({
        id: confirmedId,
        eventCode: confirmedCode,
        name: payload.name,
        venue: payload.venue,
        category: payload.category,
        startsAt: payload.starts_at,
        ticketPrice: payload.ticket_price,
        seatsAvailable: payload.seats_available,
      })
      setEventListRefresh((prev) => ({
        attempt: prev.attempt + 1,
        silent: true,
      }))

      queueMicrotask(() => {
        confirmationRef.current?.focus()
      })
    } catch {
      if (!isMountedRef.current || controller.signal.aborted) {
        return
      }
      setSubmitError('Unable to reach the event management service. Check your connection and try again.')
    } finally {
      if (submitAbortRef.current === controller) {
        submitAbortRef.current = null
      }
      submitInFlightRef.current = false
      if (isMountedRef.current) {
        setIsSubmitting(false)
      }
    }
  }

  return (
    <section
      aria-labelledby="admin-portal-heading"
      className="dashboard-reveal w-full space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-amber-500/20 pb-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
            Admin Portal
          </p>
          <h2
            id="admin-portal-heading"
            className="mt-1.5 text-2xl font-black tracking-[-0.03em] text-[#faf7f2] uppercase sm:text-3xl"
          >
            Event management
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!isCreateFormOpen && (
            <button
              ref={createButtonRef}
              type="button"
              onClick={handleOpenCreateForm}
              className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold tracking-wide text-[#090807] uppercase transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090807]"
            >
              Create event
            </button>
          )}
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onBackToEvents}
            className="inline-flex items-center justify-center rounded-lg border border-amber-500/35 bg-transparent px-4 py-2 text-xs font-semibold tracking-wide text-amber-200 uppercase transition-colors duration-150 hover:border-amber-400 hover:bg-amber-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090807] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Back to events
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-amber-500/25 bg-[#12100e] p-6 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-8">
        <div
          aria-hidden="true"
          className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-65"
        />
        <div className="relative z-10 max-w-2xl space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/45 bg-amber-400/15 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200 uppercase">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              Administrator Access
            </span>
            {adminEmail !== null && <span className="text-sm text-stone-300">{adminEmail}</span>}
          </div>
          <p className="text-sm leading-relaxed text-stone-300">
            Create upcoming events with schedule details, ticket pricing, and initial seat
            inventory.
          </p>
        </div>
      </div>

      {createdConfirmation !== null && (
        <div
          ref={confirmationRef}
          tabIndex={-1}
          role="status"
          aria-live="polite"
          className="ticket-stub-reveal relative overflow-hidden rounded-2xl border border-amber-400/45 bg-[#16130f] p-5 shadow-[0_20px_50px_-24px_rgba(245,158,11,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold tracking-[0.22em] text-amber-300 uppercase">
                Event Created
              </p>
              <p className="mt-1 text-lg font-extrabold tracking-tight text-[#faf7f2]">
                {createdConfirmation.name}
              </p>
              <p className="mt-1 text-sm text-stone-300">
                {createdConfirmation.venue} ·{' '}
                <span className="capitalize">{createdConfirmation.category}</span> ·{' '}
                <time dateTime={createdConfirmation.startsAt}>
                  {formatLocalDateTime(createdConfirmation.startsAt)}
                </time>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 border-t border-dashed border-amber-400/30 pt-3 text-sm sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
              <div>
                <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Event Code
                </span>
                <span className="font-mono font-bold text-amber-300">
                  {createdConfirmation.eventCode}
                </span>
              </div>
              {createdConfirmation.id !== null && (
                <div>
                  <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                    Event ID
                  </span>
                  <span className="font-mono font-bold text-[#faf7f2]">
                    #{createdConfirmation.id}
                  </span>
                </div>
              )}
              <div>
                <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Price
                </span>
                <span className="font-semibold text-[#faf7f2]">
                  {formatDecimalPrice(createdConfirmation.ticketPrice)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Seats
                </span>
                <span className="font-semibold text-[#faf7f2]">
                  {createdConfirmation.seatsAvailable}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {isCreateFormOpen && (
        <EventForm
          eyebrow="Schedule Publication"
          title="Create new event"
          description="Enter the event details in your local time. Schedules are normalized to UTC before saving."
          submitLabel="Create event"
          submittingLabel="Creating event…"
          isSubmitting={isSubmitting}
          serverError={submitError}
          serverFieldErrors={serverFieldErrors}
          onClearServerError={handleClearServerError}
          onSubmit={handleCreateSubmit}
          onCancel={handleCancelCreateForm}
        />
      )}

      <AdminEventList
        accessToken={accessToken}
        refreshRequest={eventListRefresh}
        onUnauthorized={onUnauthorized}
      />
    </section>
  )
}
