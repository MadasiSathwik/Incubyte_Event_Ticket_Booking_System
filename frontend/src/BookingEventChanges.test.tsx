import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { formatLocalDateTime } from './formatting'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  document.body.style.overflow = ''
})

type FetchCall = Parameters<typeof fetch>

interface MockEventState {
  id: number
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string
  seats_available: number
  booking_opens_at: string | null
  release_status: 'scheduled' | 'released'
}

function getRequestUrl(input: RequestInfo | URL): string {
  return typeof input === 'string'
    ? input
    : input instanceof URL
      ? input.pathname + input.search
      : input.url
}

function getCallHeaders(call: FetchCall): Headers {
  const [input, init] = call
  if (init?.headers !== undefined) {
    return new Headers(init.headers)
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.headers
  }
  return new Headers()
}

function getCallBodyJson(call: FetchCall): Record<string, unknown> {
  const [, init] = call
  return typeof init?.body === 'string'
    ? (JSON.parse(init.body) as Record<string, unknown>)
    : {}
}

function expectValidIdempotencyKey(call: FetchCall): string {
  const key = getCallHeaders(call).get('idempotency-key')
  expect(key).not.toBeNull()
  if (!key) {
    throw new Error('Expected Idempotency-Key header on booking request')
  }
  expect(key.trim().length).toBeGreaterThan(0)
  expect(key.length).toBeLessThanOrEqual(128)
  return key
}

function createInitialEvent(overrides?: Partial<MockEventState>): MockEventState {
  return {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Midnight Music Festival',
    venue: 'Gachibowli Stadium, Hyderabad',
    category: 'music',
    starts_at: '2035-12-31T16:30:00+00:00',
    ticket_price: '1499.00',
    seats_available: 20,
    booking_opens_at: null,
    release_status: 'released',
    ...overrides,
  }
}

function createEventDetailsMock(options?: {
  email?: string
  accessToken?: string
  initialEvent?: MockEventState
  onBook?: (ctx: {
    eventId: number
    body: Record<string, unknown>
    headers: Headers
    callNumber: number
    currentEvent: MockEventState | null
    setEvent: (next: MockEventState | null) => void
  }) => Promise<Response> | Response
  onEventsGet?: (ctx: {
    callNumber: number
    headers: Headers
    currentEvent: MockEventState | null
  }) => Promise<Response> | Response
}) {
  const activeEmail = options?.email ?? 'customer@example.com'
  const activeToken = options?.accessToken ?? 'fictional-event-change-token'
  let currentEvent: MockEventState | null =
    options?.initialEvent === undefined ? createInitialEvent() : { ...options.initialEvent }
  let bookCallCount = 0
  let eventsGetCount = 0

  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const [pathname] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = new Headers(init?.headers)

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(JSON.stringify({ access_token: activeToken, token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: activeEmail, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if ((pathname === '/api/events' || pathname === '/api/events/search') && method === 'GET') {
      eventsGetCount += 1
      if (options?.onEventsGet !== undefined) {
        return await options.onEventsGet({
          callNumber: eventsGetCount,
          headers,
          currentEvent,
        })
      }
      return new Response(JSON.stringify(currentEvent !== null ? [currentEvent] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const bookMatch = /^\/api\/events\/(\d+)\/book$/.exec(pathname)
    if (bookMatch && method === 'POST') {
      bookCallCount += 1
      const eventId = Number(bookMatch[1])
      const parsedBody =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

      if (options?.onBook !== undefined) {
        return await options.onBook({
          eventId,
          body: parsedBody,
          headers,
          callNumber: bookCallCount,
          currentEvent,
          setEvent: (next) => {
            currentEvent = next !== null ? { ...next } : null
          },
        })
      }

      if (currentEvent === null || currentEvent.id !== eventId) {
        return new Response(JSON.stringify({ detail: 'Event not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const venueMatches = parsedBody.expected_venue === currentEvent.venue
      const timeMatches =
        typeof parsedBody.expected_starts_at === 'string' &&
        Date.parse(parsedBody.expected_starts_at) === Date.parse(currentEvent.starts_at)
      const priceMatches = parsedBody.expected_ticket_price === currentEvent.ticket_price

      if (!venueMatches || !timeMatches) {
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      if (!priceMatches) {
        return new Response(JSON.stringify({ detail: 'Ticket price has changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const bookedTickets = typeof parsedBody.tickets === 'number' ? parsedBody.tickets : 1
      currentEvent = {
        ...currentEvent,
        seats_available: Math.max(0, currentEvent.seats_available - bookedTickets),
      }
      return new Response(JSON.stringify({ id: 700 + bookCallCount }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: `Unhandled ${method} ${requestUrl}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  return {
    fetchSpy,
    setEvent(next: MockEventState | null) {
      currentEvent = next !== null ? { ...next } : null
    },
    getEvent() {
      return currentEvent
    },
  }
}

function findBookCalls(fetchSpy: ReturnType<typeof vi.spyOn>): FetchCall[] {
  return (fetchSpy.mock.calls as FetchCall[]).filter(([input, init]) => {
    const pathname = getRequestUrl(input).split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    return /^\/api\/events\/\d+\/book$/.test(pathname) && method === 'POST'
  })
}

function findEventsGetCalls(fetchSpy: ReturnType<typeof vi.spyOn>): FetchCall[] {
  return (fetchSpy.mock.calls as FetchCall[]).filter(([input, init]) => {
    const pathname = getRequestUrl(input).split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    return (pathname === '/api/events' || pathname === '/api/events/search') && method === 'GET'
  })
}

async function signInAndSubmitBooking(options: {
  email?: string
  password?: string
  eventName?: string
  tickets?: number
}) {
  const email = options.email ?? 'customer@example.com'
  const password = options.password ?? 'correct-horse-battery-staple'
  const eventName = options.eventName ?? 'Hyderabad Midnight Music Festival'

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  const cardHeading = await screen.findByRole('heading', { name: eventName })
  const card = cardHeading.closest<HTMLElement>('article, li')
  expect(card).not.toBeNull()
  if (!card) {
    throw new Error(`Expected card for ${eventName}`)
  }

  fireEvent.click(within(card).getByRole('button', { name: /^book now$/i }))

  const drawer = await screen.findByRole('dialog')
  if (options.tickets !== undefined && options.tickets !== 1) {
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), {
      target: { value: String(options.tickets) },
    })
  }
  fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))
}

function findConfirmationDialogSync(): HTMLElement | null {
  const dialogs = screen.queryAllByRole('dialog')
  return (
    dialogs.find((dialog) => within(dialog).queryByRole('button', { name: /^confirm/i }) !== null) ??
    null
  )
}

async function findConfirmationDialog(): Promise<HTMLElement> {
  let matchedDialog: HTMLElement | null = null
  await waitFor(() => {
    matchedDialog = findConfirmationDialogSync()
    expect(matchedDialog).not.toBeNull()
  })
  if (matchedDialog === null) {
    throw new Error('Expected confirmation dialog')
  }
  return matchedDialog
}

test('1. booking sends the venue and start time actually displayed to the customer', async () => {
  const initialEvent = createInitialEvent({
    venue: 'Shilpakala Vedika, Hyderabad',
    starts_at: '2035-12-31T16:30:00+00:00',
  })
  const { fetchSpy } = createEventDetailsMock({ initialEvent })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(1)
  })

  const body = getCallBodyJson(findBookCalls(fetchSpy)[0])
  expect(body.expected_venue).toBe('Shilpakala Vedika, Hyderabad')
  expect(body.expected_starts_at).toBe('2035-12-31T16:30:00+00:00')
})

test('2. existing tickets, expected_ticket_price, Authorization, and Idempotency-Key are preserved', async () => {
  const accessToken = 'fictional-full-payload-token'
  const initialEvent = createInitialEvent({
    ticket_price: '1499.00',
    venue: 'Gachibowli Stadium, Hyderabad',
    starts_at: '2035-12-31T16:30:00+00:00',
  })
  const { fetchSpy } = createEventDetailsMock({ accessToken, initialEvent })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(1)
  })

  const call = findBookCalls(fetchSpy)[0]
  const headers = getCallHeaders(call)
  expect(headers.get('authorization')).toBe(`Bearer ${accessToken}`)
  expect(headers.get('content-type')).toMatch(/application\/json/i)
  expectValidIdempotencyKey(call)

  expect(getCallBodyJson(call)).toEqual({
    tickets: 2,
    expected_ticket_price: '1499.00',
    expected_venue: 'Gachibowli Stadium, Hyderabad',
    expected_starts_at: '2035-12-31T16:30:00+00:00',
  })
})

test('3. venue-change conflict triggers an event refresh and explicit customer confirmation', async () => {
  const initialEvent = createInitialEvent({ venue: 'City Hall, Hyderabad' })
  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.venue === 'City Hall, Hyderabad') {
        setEvent({ ...currentEvent, venue: 'HICC Convention Hall, Hyderabad' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 701 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  await waitFor(() => {
    expect(findEventsGetCalls(fetchSpy).length).toBeGreaterThanOrEqual(2)
  })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toContain('City Hall, Hyderabad')
  expect(dialog.textContent).toContain('HICC Convention Hall, Hyderabad')
  expect(within(dialog).getByRole('button', { name: /^confirm\b/i })).toBeTruthy()
  expect(findBookCalls(fetchSpy)).toHaveLength(1)
})

test('4. start-time change displays previous and revised local event times', async () => {
  const previousStartsAt = '2035-12-31T16:30:00+00:00'
  const revisedStartsAt = '2036-01-03T18:45:00+00:00'
  const initialEvent = createInitialEvent({ starts_at: previousStartsAt })

  createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.starts_at === previousStartsAt) {
        setEvent({ ...currentEvent, starts_at: revisedStartsAt })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 702 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toContain(formatLocalDateTime(previousStartsAt))
  expect(dialog.textContent).toContain(formatLocalDateTime(revisedStartsAt))
})

test('5. combined changes display both previous and revised venue and schedule', async () => {
  const previousStartsAt = '2035-12-31T16:30:00+00:00'
  const revisedStartsAt = '2036-01-05T14:00:00+00:00'
  const initialEvent = createInitialEvent({
    venue: 'Gachibowli Stadium, Hyderabad',
    starts_at: previousStartsAt,
  })

  createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.venue === 'Gachibowli Stadium, Hyderabad') {
        setEvent({
          ...currentEvent,
          venue: 'Boulder Hills Arena, Hyderabad',
          starts_at: revisedStartsAt,
        })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 703 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toContain('Gachibowli Stadium, Hyderabad')
  expect(dialog.textContent).toContain('Boulder Hills Arena, Hyderabad')
  expect(dialog.textContent).toContain(formatLocalDateTime(previousStartsAt))
  expect(dialog.textContent).toContain(formatLocalDateTime(revisedStartsAt))
})

test('6. simultaneous price change also displays revised price and correct total', async () => {
  const previousStartsAt = '2035-12-31T16:30:00+00:00'
  const revisedStartsAt = '2036-01-06T15:15:00+00:00'
  const initialEvent = createInitialEvent({
    venue: 'Gachibowli Stadium, Hyderabad',
    starts_at: previousStartsAt,
    ticket_price: '1499.00',
  })

  createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.ticket_price === '1499.00') {
        setEvent({
          ...currentEvent,
          venue: 'HITEX Exhibition Grounds, Hyderabad',
          starts_at: revisedStartsAt,
          ticket_price: '1899.00',
        })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 704 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toContain('Gachibowli Stadium, Hyderabad')
  expect(dialog.textContent).toContain('HITEX Exhibition Grounds, Hyderabad')
  expect(dialog.textContent).toMatch(/1,499\.00/)
  expect(dialog.textContent).toMatch(/1,899\.00/)
  expect(dialog.textContent).toMatch(/3,798\.00/)
})

test('7. no automatic purchase retry occurs after an event-details conflict', async () => {
  const initialEvent = createInitialEvent({ venue: 'Ravindra Bharathi, Hyderabad' })
  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.venue === 'Ravindra Bharathi, Hyderabad') {
        setEvent({ ...currentEvent, venue: 'Shilpakala Vedika, Hyderabad' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 705 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(within(dialog).getByRole('button', { name: /^confirm\b/i })).toBeTruthy()

  // Allow microtasks and state effects to settle to verify no second booking was dispatched
  await waitFor(() => {
    expect(findEventsGetCalls(fetchSpy).length).toBeGreaterThanOrEqual(2)
  })
  expect(findBookCalls(fetchSpy)).toHaveLength(1)
  expect(screen.queryByRole('status')).toBeNull()
})

test('8. confirmation submits revised details, original quantity, and a fresh Idempotency-Key', async () => {
  const initialEvent = createInitialEvent({
    venue: 'City Hall, Hyderabad',
    starts_at: '2035-12-31T16:30:00+00:00',
    ticket_price: '1499.00',
  })
  const revisedStartsAt = '2036-01-08T17:00:00+00:00'

  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ body, currentEvent, setEvent }) => {
      if (currentEvent !== null && body.expected_venue === 'City Hall, Hyderabad') {
        setEvent({
          ...currentEvent,
          venue: 'LB Stadium, Hyderabad',
          starts_at: revisedStartsAt,
        })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 706 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 3 })

  const dialog = await findConfirmationDialog()
  fireEvent.click(within(dialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(2)
  })

  const [firstCall, secondCall] = findBookCalls(fetchSpy)
  const firstKey = expectValidIdempotencyKey(firstCall)
  const secondKey = expectValidIdempotencyKey(secondCall)
  expect(secondKey).not.toBe(firstKey)

  expect(getCallBodyJson(secondCall)).toEqual({
    tickets: 3,
    expected_ticket_price: '1499.00',
    expected_venue: 'LB Stadium, Hyderabad',
    expected_starts_at: revisedStartsAt,
  })

  const status = await screen.findByRole('status')
  expect(status.textContent).toMatch(/706/)
})

test('9. cancelling event-change confirmation creates no booking', async () => {
  const initialEvent = createInitialEvent({ venue: 'City Hall, Hyderabad' })
  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.venue === 'City Hall, Hyderabad') {
        setEvent({ ...currentEvent, venue: 'New City Arena, Hyderabad' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 707 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  fireEvent.click(within(dialog).getByRole('button', { name: /^cancel$/i }))

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  expect(findBookCalls(fetchSpy)).toHaveLength(1)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByText(/\b707\b/)).toBeNull()
  expect(screen.getAllByText('New City Arena, Hyderabad').length).toBeGreaterThan(0)
})

test('10. selected ticket quantity remains intact throughout confirmation', async () => {
  const initialEvent = createInitialEvent({
    venue: 'City Hall, Hyderabad',
    ticket_price: '1000.00',
  })
  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null && currentEvent.venue === 'City Hall, Hyderabad') {
        setEvent({
          ...currentEvent,
          venue: 'Updated Amphitheatre, Hyderabad',
          ticket_price: '1250.00',
        })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 708 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 4 })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toMatch(/4 tickets/i)
  expect(dialog.textContent).toMatch(/5,000\.00/)

  fireEvent.click(within(dialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(2)
  })
  expect(getCallBodyJson(findBookCalls(fetchSpy)[1]).tickets).toBe(4)

  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toMatch(/4 tickets/i)
})

test('11. a second event change during confirmation requires renewed confirmation', async () => {
  const initialEvent = createInitialEvent({ venue: 'Venue Alpha' })
  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ body, currentEvent, setEvent }) => {
      if (currentEvent !== null && body.expected_venue === 'Venue Alpha') {
        setEvent({ ...currentEvent, venue: 'Venue Beta' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (currentEvent !== null && body.expected_venue === 'Venue Beta') {
        setEvent({ ...currentEvent, venue: 'Venue Gamma' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 709 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const firstDialog = await findConfirmationDialog()
  expect(firstDialog.textContent).toContain('Venue Alpha')
  expect(firstDialog.textContent).toContain('Venue Beta')

  fireEvent.click(within(firstDialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    const active = findConfirmationDialogSync()
    expect(active).not.toBeNull()
    expect(active?.textContent).toContain('Venue Gamma')
  })

  const secondDialog = await findConfirmationDialog()
  expect(secondDialog.textContent).toContain('Venue Beta')
  expect(secondDialog.textContent).toContain('Venue Gamma')
  expect(findBookCalls(fetchSpy)).toHaveLength(2)

  fireEvent.click(within(secondDialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(3)
  })
  expect(getCallBodyJson(findBookCalls(fetchSpy)[2]).expected_venue).toBe('Venue Gamma')
})

test('12. sold-out, started, or unavailable events cannot be confirmed', async () => {
  const soldOutScenario = createEventDetailsMock({
    initialEvent: createInitialEvent({ id: 42, venue: 'Open Hall', seats_available: 5 }),
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null) {
        setEvent({ ...currentEvent, venue: 'Closed Hall', seats_available: 0 })
      }
      return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  const soldOutAlert = await screen.findByRole('alert')
  expect(soldOutAlert.textContent).toMatch(/sold out/i)
  expect(findBookCalls(soldOutScenario.fetchSpy)).toHaveLength(1)

  cleanup()
  vi.restoreAllMocks()

  // Event started during venue/time edit conflict
  const startedScenario = createEventDetailsMock({
    initialEvent: createInitialEvent({ id: 43, venue: 'Open Hall' }),
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null) {
        setEvent({
          ...currentEvent,
          venue: 'Updated Hall',
          starts_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        })
      }
      return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(await screen.findByText(/already started/i)).toBeTruthy()
  expect(findBookCalls(startedScenario.fetchSpy)).toHaveLength(1)

  cleanup()
  vi.restoreAllMocks()

  // Event removed/unavailable after conflict
  const unavailableScenario = createEventDetailsMock({
    initialEvent: createInitialEvent({ id: 44, venue: 'Open Hall' }),
    onBook: ({ setEvent }) => {
      setEvent(null)
      return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(await screen.findByText(/no longer available/i)).toBeTruthy()
  expect(findBookCalls(unavailableScenario.fetchSpy)).toHaveLength(1)
})

test('13. network failures preserve safe retry behaviour with the matching Idempotency-Key', async () => {
  const initialEvent = createInitialEvent({ venue: 'Hall One' })
  let confirmAttempts = 0

  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ body, currentEvent, setEvent }) => {
      if (currentEvent !== null && body.expected_venue === 'Hall One') {
        setEvent({ ...currentEvent, venue: 'Hall Two' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      confirmAttempts += 1
      if (confirmAttempts === 1) {
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return new Response(JSON.stringify({ id: 710 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  fireEvent.click(within(dialog).getByRole('button', { name: /^confirm\b/i }))

  const retryAlert = await within(dialog).findByRole('alert')
  expect(retryAlert.textContent).toMatch(/connection|try again/i)
  const retryDialog = await findConfirmationDialog()

  fireEvent.click(within(retryDialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(3)
  })

  const calls = findBookCalls(fetchSpy)
  const initialKey = expectValidIdempotencyKey(calls[0])
  const failedConfirmKey = expectValidIdempotencyKey(calls[1])
  const retryConfirmKey = expectValidIdempotencyKey(calls[2])

  expect(failedConfirmKey).not.toBe(initialKey)
  expect(retryConfirmKey).toBe(failedConfirmKey)
})

test('14. a failed event refresh does not submit a purchase using stale information', async () => {
  const initialEvent = createInitialEvent({ venue: 'Original Venue' })
  let shouldFailNextGet = false

  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: () => {
      shouldFailNextGet = true
      return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
    onEventsGet: ({ currentEvent }) => {
      if (shouldFailNextGet) {
        return new Response(JSON.stringify({ detail: 'Service unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify(currentEvent !== null ? [currentEvent] : []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const failureAlert = await screen.findByRole('alert')
  expect(failureAlert.textContent).toMatch(/could not be loaded|refresh|try again/i)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(findBookCalls(fetchSpy)).toHaveLength(1)
})

test('15. session expiration and account switching clear stale confirmation information', async () => {
  const initialEvent = createInitialEvent({ venue: 'Hall Alpha' })
  let nextBookUnauthorized = false

  createEventDetailsMock({
    email: 'alice@example.com',
    initialEvent,
    onBook: ({ body, currentEvent, setEvent }) => {
      if (nextBookUnauthorized) {
        return new Response(JSON.stringify({ detail: 'Not authenticated' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (currentEvent !== null && body.expected_venue === 'Hall Alpha') {
        setEvent({ ...currentEvent, venue: 'Hall Beta' })
        nextBookUnauthorized = true
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 711 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ email: 'alice@example.com', tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toContain('Hall Beta')

  fireEvent.click(within(dialog).getByRole('button', { name: /^confirm\b/i }))

  const expiredAlert = await screen.findByRole('alert')
  expect(expiredAlert.textContent).toMatch(/session expired/i)
  expect(screen.queryByRole('dialog')).toBeNull()

  // Now switch account and confirm no stale dialog from Alice leaks to Bob
  vi.restoreAllMocks()
  createEventDetailsMock({
    email: 'bob@example.com',
    accessToken: 'bob-fresh-token',
    initialEvent: createInitialEvent({ venue: 'Bob Fresh Hall' }),
  })

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'bob@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'bob-secret' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  await screen.findByRole('heading', { name: 'Hyderabad Midnight Music Festival' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('Hall Beta')).toBeNull()
})

test('16. existing idempotency replay behaviour remains safe after HTTP 503 uncertain outcome', async () => {
  const initialEvent = createInitialEvent({ venue: 'Hall One' })
  let confirmCalls = 0

  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ body, currentEvent, setEvent }) => {
      if (currentEvent !== null && body.expected_venue === 'Hall One') {
        setEvent({ ...currentEvent, venue: 'Hall Revised' })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      confirmCalls += 1
      if (confirmCalls === 1) {
        return new Response(JSON.stringify({ detail: 'Temporarily unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 712 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  fireEvent.click(within(dialog).getByRole('button', { name: /^confirm\b/i }))

  const retryAlert = await within(dialog).findByRole('alert')
  expect(retryAlert.textContent).toMatch(/unable to complete booking|try again/i)

  const retryDialog = await findConfirmationDialog()
  fireEvent.click(within(retryDialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(3)
  })

  const calls = findBookCalls(fetchSpy)
  const firstConfirmKey = expectValidIdempotencyKey(calls[1])
  const retryConfirmKey = expectValidIdempotencyKey(calls[2])
  expect(retryConfirmKey).toBe(firstConfirmKey)

  const confirmed = await screen.findByRole('status')
  expect(confirmed.textContent).toMatch(/712/)
})

test('17. equivalent timezone representations do not produce misleading schedule-change comparisons', async () => {
  const utcStartsAt = '2035-12-31T16:30:00+00:00'
  const equivalentIstStartsAt = '2035-12-31T22:00:00+05:30'
  const initialEvent = createInitialEvent({
    venue: 'Old Hall, Hyderabad',
    starts_at: utcStartsAt,
  })

  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ body, currentEvent, setEvent }) => {
      if (currentEvent !== null && body.expected_venue === 'Old Hall, Hyderabad') {
        setEvent({
          ...currentEvent,
          venue: 'Updated Hall, Hyderabad',
          starts_at: equivalentIstStartsAt,
        })
        return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 713 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(dialog.textContent).toContain('Old Hall, Hyderabad')
  expect(dialog.textContent).toContain('Updated Hall, Hyderabad')
  expect(within(dialog).queryByText(/previous.*(?:time|date|schedule|start)/i)).toBeNull()
  const localTime = formatLocalDateTime(utcStartsAt)
  const localTimeOccurrences = (dialog.textContent?.split(localTime).length ?? 1) - 1
  expect(localTimeOccurrences).toBeLessThanOrEqual(1)

  fireEvent.click(within(dialog).getByRole('button', { name: /^confirm\b/i }))

  await waitFor(() => {
    expect(findBookCalls(fetchSpy)).toHaveLength(2)
  })
  expect(getCallBodyJson(findBookCalls(fetchSpy)[1]).expected_starts_at).toBe(
    equivalentIstStartsAt,
  )
})

test('18. confirmation dialog supports accessible headings, keyboard focus trapping, and Escape', async () => {
  const initialEvent = createInitialEvent({ venue: 'Hall One' })
  const { fetchSpy } = createEventDetailsMock({
    initialEvent,
    onBook: ({ currentEvent, setEvent }) => {
      if (currentEvent !== null) {
        setEvent({ ...currentEvent, venue: 'Hall Two' })
      }
      return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  render(<App />)
  await signInAndSubmitBooking({ tickets: 2 })

  const dialog = await findConfirmationDialog()
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  const heading = within(dialog).getByRole('heading')
  expect(heading.textContent?.trim().length).toBeGreaterThan(0)
  expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id)
  const describedById = dialog.getAttribute('aria-describedby')
  expect(describedById).toBeTruthy()

  const cancelButton = within(dialog).getByRole('button', { name: /^cancel$/i })
  const confirmButton = within(dialog).getByRole('button', { name: /^confirm\b/i })
  expect(document.activeElement).toBe(cancelButton)

  fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(confirmButton)

  fireEvent.keyDown(dialog, { key: 'Tab' })
  expect(document.activeElement).toBe(cancelButton)

  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(findBookCalls(fetchSpy)).toHaveLength(1)
})
