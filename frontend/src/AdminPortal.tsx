import { useEffect, useRef, useState } from 'react'
import AddSeatsForm from './AddSeatsForm'
import AdminEventList, {
  type AdminCardAction,
  type AdminEventRefreshRequest,
  type AdminEventRemovalPatch,
  type AdminEventSeatPatch,
  type AdminEventUpdatePatch,
} from './AdminEventList'
import DeleteEventDialog from './DeleteEventDialog'
import EventForm, {
  type EventFormFieldErrors,
  type EventFormValues,
  type EventSubmissionPayload,
} from './EventForm'
import { formatDecimalPrice, formatIsoToLocalDateTimeInput } from './formatting'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

interface AdminPortalProps {
  accessToken: string
  adminEmail: string | null
  onUnauthorized: () => void
}

type ActiveEventEditor =
  | { mode: 'closed' }
  | { mode: 'create'; sessionId: number }
  | { mode: 'edit'; event: UpcomingEvent; sessionId: number }
  | { mode: 'addSeats'; event: UpcomingEvent; sessionId: number }

type EventActionConfirmation =
  | {
      kind: 'created' | 'updated'
      id: number | null
      eventCode: string
      name: string
    }
  | {
      kind: 'seatsAdded'
      id: number
      eventCode: string
      name: string
      seatsAdded: number
      seatsAvailable: number
    }
  | {
      kind: 'deleted'
      id: number
      eventCode: string
      name: string
    }

interface EventMutationApiResponse {
  id?: unknown
  event_code?: unknown
  seats_available?: unknown
  detail?: unknown
}

const API_FIELD_MAP: Record<string, { key: keyof EventFormValues | null; label: string }> = {
  event_code: { key: 'eventCode', label: 'Event code' },
  name: { key: 'name', label: 'Event name' },
  venue: { key: 'venue', label: 'Venue' },
  category: { key: 'category', label: 'Category' },
  starts_at: { key: 'startsAtLocal', label: 'Start date and time' },
  ticket_price: { key: 'ticketPrice', label: 'Ticket price' },
  seats_available: { key: 'seatsAvailable', label: 'Available seats' },
  booking_opens_at: { key: 'bookingOpensAtLocal', label: 'Release date and time' },
  seats: { key: null, label: 'Additional seats' },
}

function parseApiErrorDetail(payload: EventMutationApiResponse | null): {
  summary: string | null
  fieldErrors: EventFormFieldErrors
} {
  if (payload === null) {
    return { summary: null, fieldErrors: {} }
  }

  if (typeof payload.detail === 'string') {
    const trimmed = payload.detail.trim()
    const fieldErrors: EventFormFieldErrors = {}
    if (/booking_opens_at/i.test(trimmed)) {
      fieldErrors.bookingOpensAtLocal = trimmed
    }
    return {
      summary: trimmed.length > 0 ? trimmed : null,
      fieldErrors,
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

    let mappedField: { key: keyof EventFormValues | null; label: string } | undefined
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
      if (mappedField.key !== null && !(mappedField.key in fieldErrors)) {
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

function buildEditInitialValues(event: UpcomingEvent): EventFormValues {
  const hasScheduledRelease =
    typeof event.booking_opens_at === 'string' && event.booking_opens_at.trim().length > 0

  return {
    eventCode: event.event_code,
    name: event.name,
    venue: event.venue,
    category: event.category,
    startsAtLocal: formatIsoToLocalDateTimeInput(event.starts_at),
    ticketPrice: formatDecimalPrice(event.ticket_price),
    seatsAvailable: String(event.seats_available),
    releaseMode: hasScheduledRelease ? 'scheduled' : 'immediate',
    bookingOpensAtLocal: hasScheduledRelease
      ? formatIsoToLocalDateTimeInput(event.booking_opens_at!)
      : '',
  }
}

function formatConfirmationCopy(confirmation: EventActionConfirmation): {
  eyebrow: string
  message: string
} {
  switch (confirmation.kind) {
    case 'created':
      return {
        eyebrow: 'Event Created',
        message: `Published "${confirmation.name}" (${confirmation.eventCode}) to the upcoming schedule.`,
      }
    case 'updated':
      return {
        eyebrow: 'Event Updated',
        message: `Saved updates for "${confirmation.name}" (${confirmation.eventCode}).`,
      }
    case 'seatsAdded':
      return {
        eyebrow: 'Seats Added',
        message: `Added ${confirmation.seatsAdded} ${
          confirmation.seatsAdded === 1 ? 'seat' : 'seats'
        } to "${confirmation.name}" (${confirmation.eventCode}). Updated availability: ${
          confirmation.seatsAvailable
        } ${confirmation.seatsAvailable === 1 ? 'seat' : 'seats'}.`,
      }
    case 'deleted':
      return {
        eyebrow: 'Event Deleted',
        message: `Deleted "${confirmation.name}" (${confirmation.eventCode}) from the upcoming schedule.`,
      }
  }
}

export default function AdminPortal({
  accessToken,
  adminEmail,
  onUnauthorized,
}: AdminPortalProps) {
  const [activeEditor, setActiveEditor] = useState<ActiveEventEditor>({ mode: 'closed' })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [serverFieldErrors, setServerFieldErrors] = useState<EventFormFieldErrors>({})
  const [deleteTarget, setDeleteTarget] = useState<UpcomingEvent | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [actionConfirmation, setActionConfirmation] =
    useState<EventActionConfirmation | null>(null)
  const [eventListRefresh, setEventListRefresh] = useState<AdminEventRefreshRequest>({
    attempt: 0,
    silent: false,
  })
  const [seatPatch, setSeatPatch] = useState<AdminEventSeatPatch | null>(null)
  const [removedEventPatch, setRemovedEventPatch] = useState<AdminEventRemovalPatch | null>(null)
  const [updatedEventPatch, setUpdatedEventPatch] = useState<AdminEventUpdatePatch | null>(null)

  const editorSessionCounterRef = useRef(0)
  const seatPatchSeqRef = useRef(0)
  const removalPatchSeqRef = useRef(0)
  const updatePatchSeqRef = useRef(0)
  const submitInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const submitAbortRef = useRef<AbortController | null>(null)
  const createButtonRef = useRef<HTMLButtonElement>(null)
  const cardActionTriggerRef = useRef<HTMLButtonElement | null>(null)
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)
  const confirmationRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      submitAbortRef.current?.abort()
    }
  }, [])

  function triggerSilentListRefresh() {
    setEventListRefresh((prev) => ({
      attempt: prev.attempt + 1,
      silent: true,
    }))
  }

  function handleOpenCreateForm() {
    if (submitInFlightRef.current) {
      return
    }
    editorSessionCounterRef.current += 1
    cardActionTriggerRef.current = null
    setSubmitError(null)
    setServerFieldErrors({})
    setActionConfirmation(null)
    setActiveEditor({ mode: 'create', sessionId: editorSessionCounterRef.current })
  }

  function openCardEditor(
    mode: 'edit' | 'addSeats',
    event: UpcomingEvent,
    triggerElement: HTMLButtonElement,
  ) {
    if (submitInFlightRef.current) {
      return
    }
    editorSessionCounterRef.current += 1
    cardActionTriggerRef.current = triggerElement
    setSubmitError(null)
    setServerFieldErrors({})
    setActionConfirmation(null)
    setActiveEditor({
      mode,
      event,
      sessionId: editorSessionCounterRef.current,
    })
  }

  function handleOpenEditForm(event: UpcomingEvent, triggerElement: HTMLButtonElement) {
    openCardEditor('edit', event, triggerElement)
  }

  function handleOpenAddSeatsForm(event: UpcomingEvent, triggerElement: HTMLButtonElement) {
    openCardEditor('addSeats', event, triggerElement)
  }

  function handleCancelForm() {
    if (submitInFlightRef.current) {
      return
    }
    const previousMode = activeEditor.mode
    const cardTrigger = cardActionTriggerRef.current
    cardActionTriggerRef.current = null

    setActiveEditor({ mode: 'closed' })
    setSubmitError(null)
    setServerFieldErrors({})

    queueMicrotask(() => {
      if (
        (previousMode === 'edit' || previousMode === 'addSeats') &&
        cardTrigger !== null &&
        cardTrigger.isConnected
      ) {
        cardTrigger.focus()
      } else {
        createButtonRef.current?.focus()
      }
    })
  }

  function handleRequestDelete(event: UpcomingEvent, triggerElement: HTMLButtonElement) {
    if (submitInFlightRef.current) {
      return
    }
    deleteTriggerRef.current = triggerElement
    setDeleteError(null)
    setDeleteTarget(event)
  }

  function handleCancelDelete() {
    if (submitInFlightRef.current) {
      return
    }
    const trigger = deleteTriggerRef.current
    deleteTriggerRef.current = null
    setDeleteTarget(null)
    setDeleteError(null)

    queueMicrotask(() => {
      if (trigger !== null && trigger.isConnected) {
        trigger.focus()
      }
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

  async function executeAdminMutation(options: {
    url: string
    method: 'POST' | 'PUT' | 'DELETE'
    body?: unknown
    actionNoun: string
    refreshOnNotFound: boolean
    onErrorMessage?: (message: string) => void
    onFieldErrors?: (fieldErrors: EventFormFieldErrors) => void
    handleStatusError?: (
      status: number,
      parsedError: { summary: string | null; fieldErrors: EventFormFieldErrors },
    ) => boolean
    isSuccessStatus: (response: Response) => boolean
    onSuccess: (apiBody: EventMutationApiResponse | null) => void
  }) {
    if (submitInFlightRef.current) {
      return
    }

    const reportError = options.onErrorMessage ?? setSubmitError
    const reportFieldErrors = options.onFieldErrors ?? setServerFieldErrors

    const controller = new AbortController()
    submitAbortRef.current = controller
    submitInFlightRef.current = true
    setIsSubmitting(true)
    setSubmitError(null)
    setDeleteError(null)
    setServerFieldErrors({})

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
      }
      const fetchInit: RequestInit = {
        method: options.method,
        headers,
        signal: controller.signal,
      }
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json'
        fetchInit.body = JSON.stringify(options.body)
      }

      const response = await fetch(options.url, fetchInit)

      if (!isMountedRef.current || controller.signal.aborted) {
        return
      }

      if (response.status === 401) {
        setDeleteTarget(null)
        onUnauthorized()
        return
      }

      const hasEmptyBody =
        response.status === 204 ||
        response.status === 205 ||
        response.headers.get('content-length') === '0'

      let apiBody: EventMutationApiResponse | null = null
      if (!hasEmptyBody) {
        try {
          apiBody = (await response.json()) as EventMutationApiResponse
        } catch {
          apiBody = null
        }
      }

      if (!isMountedRef.current || controller.signal.aborted) {
        return
      }

      const parsedError = parseApiErrorDetail(apiBody)

      if (response.status === 403) {
        reportError(
          parsedError.summary !== null
            ? `${parsedError.summary}. Only administrators can ${options.actionNoun}.`
            : `Admin access required. Only administrators can ${options.actionNoun}.`,
        )
        return
      }

      if (options.refreshOnNotFound && response.status === 404) {
        triggerSilentListRefresh()
        reportError(
          parsedError.summary !== null
            ? `${parsedError.summary}. The event list has been refreshed.`
            : 'This event could no longer be found. The event list has been refreshed.',
        )
        return
      }

      if (options.handleStatusError?.(response.status, parsedError) === true) {
        return
      }

      if (response.status === 400 || response.status === 422) {
        reportFieldErrors(parsedError.fieldErrors)
        reportError(
          parsedError.summary ?? 'Please review the submitted details and fix any validation errors.',
        )
        return
      }

      if (!options.isSuccessStatus(response)) {
        reportError(`Unable to ${options.actionNoun} right now. Please try again.`)
        return
      }

      options.onSuccess(apiBody)
    } catch {
      if (!isMountedRef.current || controller.signal.aborted) {
        return
      }
      reportError(
        'Unable to reach the event management service. Check your connection and try again.',
      )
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

  async function handleFormSubmit(payload: EventSubmissionPayload) {
    if (activeEditor.mode !== 'create' && activeEditor.mode !== 'edit') {
      return
    }

    const isEdit = activeEditor.mode === 'edit'
    const targetEventId = isEdit ? activeEditor.event.id : null

    await executeAdminMutation({
      url: isEdit ? `/api/events/${targetEventId}` : '/api/events',
      method: isEdit ? 'PUT' : 'POST',
      body: payload,
      actionNoun: isEdit ? 'update events' : 'create events',
      refreshOnNotFound: isEdit,
      handleStatusError: (status, parsedError) => {
        if (status !== 409) {
          return false
        }
        const isStaleSeatConflict =
          isEdit && parsedError.summary !== null && /seat/i.test(parsedError.summary)
        if (isStaleSeatConflict) {
          triggerSilentListRefresh()
          setServerFieldErrors({
            seatsAvailable: 'Cancel and reopen Edit to use the refreshed seat count.',
          })
          setSubmitError(
            `${parsedError.summary}. The event list has been refreshed — cancel and reopen Edit to save with the latest seat count.`,
          )
          return true
        }

        const isReleaseScheduleConflict =
          isEdit &&
          parsedError.summary !== null &&
          /(?:release|confirmed booking)/i.test(parsedError.summary)
        if (isReleaseScheduleConflict) {
          setServerFieldErrors({
            bookingOpensAtLocal:
              'Switch to Release immediately to save other updates without scheduling a future release.',
          })
          setSubmitError(
            `${parsedError.summary}. Select Release immediately to save updates while confirmed bookings exist.`,
          )
          return true
        }

        setServerFieldErrors({ eventCode: 'Use a unique event code.' })
        setSubmitError(
          parsedError.summary !== null
            ? `${parsedError.summary}. Choose a different event code and try again.`
            : 'An event with this event code already exists. Choose a different event code and try again.',
        )
        return true
      },
      isSuccessStatus: (response) => (isEdit ? response.ok : response.status === 201 || response.ok),
      onSuccess: (apiBody) => {
        const confirmedCode =
          typeof apiBody?.event_code === 'string' && apiBody.event_code.trim().length > 0
            ? apiBody.event_code
            : payload.event_code
        const confirmedId = typeof apiBody?.id === 'number' ? apiBody.id : targetEventId

        if (isEdit && confirmedId !== null) {
          updatePatchSeqRef.current += 1
          setUpdatedEventPatch({
            eventId: confirmedId,
            event_code: confirmedCode,
            name: payload.name,
            venue: payload.venue,
            category: payload.category,
            starts_at: payload.starts_at,
            ticket_price: payload.ticket_price,
            seats_available: payload.seats_available,
            ...(Object.prototype.hasOwnProperty.call(payload, 'booking_opens_at')
              ? { booking_opens_at: payload.booking_opens_at }
              : {}),
            sequence: updatePatchSeqRef.current,
          })
        }

        cardActionTriggerRef.current = null
        setActiveEditor({ mode: 'closed' })
        setSubmitError(null)
        setServerFieldErrors({})
        setActionConfirmation({
          kind: isEdit ? 'updated' : 'created',
          id: confirmedId,
          eventCode: confirmedCode,
          name: payload.name,
        })
        triggerSilentListRefresh()

        queueMicrotask(() => {
          confirmationRef.current?.focus()
        })
      },
    })
  }

  async function handleAddSeatsSubmit(seatsToAdd: number) {
    if (activeEditor.mode !== 'addSeats') {
      return
    }

    const targetEvent = activeEditor.event

    await executeAdminMutation({
      url: `/api/events/${targetEvent.id}/add-seats`,
      method: 'POST',
      body: { seats: seatsToAdd },
      actionNoun: 'add seats',
      refreshOnNotFound: true,
      handleStatusError: (status, parsedError) => {
        if (status !== 409) {
          return false
        }
        setSubmitError(
          parsedError.summary !== null
            ? `${parsedError.summary}. Enter a smaller seat count and try again.`
            : 'Adding those seats exceeds the supported maximum. Enter a smaller seat count and try again.',
        )
        return true
      },
      isSuccessStatus: (response) => response.ok,
      onSuccess: (apiBody) => {
        if (
          typeof apiBody?.seats_available !== 'number' ||
          !Number.isInteger(apiBody.seats_available) ||
          apiBody.seats_available < 0
        ) {
          setSubmitError('Received an unexpected seat count response. Please try again.')
          return
        }

        const updatedSeats = apiBody.seats_available
        const confirmedId = typeof apiBody.id === 'number' ? apiBody.id : targetEvent.id

        seatPatchSeqRef.current += 1
        setSeatPatch({
          eventId: targetEvent.id,
          seatsAvailable: updatedSeats,
          sequence: seatPatchSeqRef.current,
        })

        cardActionTriggerRef.current = null
        setActiveEditor({ mode: 'closed' })
        setSubmitError(null)
        setServerFieldErrors({})
        setActionConfirmation({
          kind: 'seatsAdded',
          id: confirmedId,
          eventCode: targetEvent.event_code,
          name: targetEvent.name,
          seatsAdded: seatsToAdd,
          seatsAvailable: updatedSeats,
        })

        queueMicrotask(() => {
          confirmationRef.current?.focus()
        })
      },
    })
  }

  async function handleConfirmDelete() {
    if (deleteTarget === null) {
      return
    }

    const targetEvent = deleteTarget

    await executeAdminMutation({
      url: `/api/events/${targetEvent.id}`,
      method: 'DELETE',
      actionNoun: 'delete events',
      refreshOnNotFound: true,
      onErrorMessage: (message) => setDeleteError(message),
      onFieldErrors: () => {},
      handleStatusError: (status, parsedError) => {
        if (status !== 409) {
          return false
        }
        setDeleteError(
          parsedError.summary !== null
            ? `${parsedError.summary}. Events with booking history cannot be deleted, so this event remains in the schedule.`
            : 'Events with booking history cannot be deleted. This event remains in the schedule.',
        )
        return true
      },
      isSuccessStatus: (response) => response.status === 204 || response.ok,
      onSuccess: () => {
        removalPatchSeqRef.current += 1
        setRemovedEventPatch({
          eventId: targetEvent.id,
          sequence: removalPatchSeqRef.current,
        })

        if (
          (activeEditor.mode === 'edit' || activeEditor.mode === 'addSeats') &&
          activeEditor.event.id === targetEvent.id
        ) {
          cardActionTriggerRef.current = null
          setActiveEditor({ mode: 'closed' })
          setSubmitError(null)
          setServerFieldErrors({})
        }

        deleteTriggerRef.current = null
        setDeleteTarget(null)
        setDeleteError(null)
        setActionConfirmation({
          kind: 'deleted',
          id: targetEvent.id,
          eventCode: targetEvent.event_code,
          name: targetEvent.name,
        })

        queueMicrotask(() => {
          confirmationRef.current?.focus()
        })
      },
    })
  }

  const activeCardAction: AdminCardAction | null =
    deleteTarget !== null
      ? { eventId: deleteTarget.id, mode: 'delete' }
      : activeEditor.mode === 'edit' || activeEditor.mode === 'addSeats'
        ? { eventId: activeEditor.event.id, mode: activeEditor.mode }
        : null
  const confirmationCopy =
    actionConfirmation !== null ? formatConfirmationCopy(actionConfirmation) : null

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
          {activeEditor.mode !== 'create' && (
            <button
              ref={createButtonRef}
              type="button"
              disabled={isSubmitting}
              onClick={handleOpenCreateForm}
              className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold tracking-wide text-[#090807] uppercase transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090807] disabled:cursor-not-allowed disabled:bg-amber-400/55"
            >
              Create event
            </button>
          )}
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-[#12100e] px-5 py-4 shadow-[0_18px_48px_-24px_rgba(0,0,0,0.85)] sm:px-6">
        <div
          aria-hidden="true"
          className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-50"
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/45 bg-amber-400/15 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200 uppercase">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              Administrator Access
            </span>
            {adminEmail !== null && <span className="text-sm text-stone-300">{adminEmail}</span>}
          </div>
          <p className="text-sm text-stone-300">
            Create events, update schedules or ticket prices, expand capacity, or delete unbooked listings.
          </p>
        </div>
      </div>

      {actionConfirmation !== null && confirmationCopy !== null && (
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
                {confirmationCopy.eyebrow}
              </p>
              <p className="mt-1 text-base font-bold tracking-tight text-[#faf7f2] sm:text-lg">
                {confirmationCopy.message}
              </p>
            </div>

            {actionConfirmation.id !== null && (
              <div className="shrink-0 border-t border-dashed border-amber-400/30 pt-3 text-sm sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
                <span className="block text-[11px] font-semibold tracking-[0.16em] text-stone-400 uppercase">
                  Event ID
                </span>
                <span className="font-mono font-bold text-amber-300">
                  #{actionConfirmation.id}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {activeEditor.mode === 'create' && (
        <EventForm
          key={`create-${activeEditor.sessionId}`}
          eyebrow="Schedule Publication"
          title="Create new event"
          description="Enter the event details in your local time. Schedules are normalized to UTC before saving."
          submitLabel="Create event"
          submittingLabel="Creating event…"
          isSubmitting={isSubmitting}
          serverError={submitError}
          serverFieldErrors={serverFieldErrors}
          onClearServerError={handleClearServerError}
          onSubmit={handleFormSubmit}
          onCancel={handleCancelForm}
        />
      )}

      {activeEditor.mode === 'edit' && (
        <EventForm
          key={`edit-${activeEditor.event.id}-${activeEditor.sessionId}`}
          eyebrow={`Editing ${activeEditor.event.event_code}`}
          title={`Edit ${activeEditor.event.name}`}
          description="Update schedule, venue, category, or ticket price. Existing seat availability stays locked during edits."
          submitLabel="Save changes"
          submittingLabel="Saving changes…"
          initialValues={buildEditInitialValues(activeEditor.event)}
          readOnlyFields={['seatsAvailable']}
          originalStartsAt={activeEditor.event.starts_at}
          originalBookingOpensAt={activeEditor.event.booking_opens_at ?? null}
          preservedSeatsAvailable={activeEditor.event.seats_available}
          isSubmitting={isSubmitting}
          serverError={submitError}
          serverFieldErrors={serverFieldErrors}
          onClearServerError={handleClearServerError}
          onSubmit={handleFormSubmit}
          onCancel={handleCancelForm}
        />
      )}

      {activeEditor.mode === 'addSeats' && (
        <AddSeatsForm
          key={`add-seats-${activeEditor.event.id}-${activeEditor.sessionId}`}
          event={activeEditor.event}
          isSubmitting={isSubmitting}
          serverError={submitError}
          onClearServerError={() => handleClearServerError()}
          onSubmit={handleAddSeatsSubmit}
          onCancel={handleCancelForm}
        />
      )}

      <AdminEventList
        accessToken={accessToken}
        refreshRequest={eventListRefresh}
        seatPatch={seatPatch}
        removedEventPatch={removedEventPatch}
        updatedEventPatch={updatedEventPatch}
        activeCardAction={activeCardAction}
        isMutating={isSubmitting}
        onEditEvent={handleOpenEditForm}
        onAddSeats={handleOpenAddSeatsForm}
        onDeleteEvent={handleRequestDelete}
        onUnauthorized={onUnauthorized}
      />

      {deleteTarget !== null && (
        <DeleteEventDialog
          event={deleteTarget}
          isDeleting={isSubmitting}
          errorMessage={deleteError}
          onCancel={handleCancelDelete}
          onConfirmDeletion={handleConfirmDelete}
        />
      )}
    </section>
  )
}
