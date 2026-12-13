import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  document.body.style.overflow = ''
})

type FetchCall = Parameters<typeof fetch>

interface MockRecoveryEvent {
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

interface StoredIdempotentRecord {
  fingerprint: string
  bookingId: number
}

interface MockBookingRecord {
  id: number
  event_id: number
  tickets: number
  total_price: string
  booked_at: string
  status: string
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
  if (key === null) {
    throw new Error('Expected Idempotency-Key header on booking request')
  }
  expect(key.trim().length).toBeGreaterThan(0)
  expect(key.length).toBeLessThanOrEqual(128)
  return key
}

function normalizePriceUnits(value: string | number): number {
  const raw = typeof value === 'number' ? value.toFixed(2) : value.trim()
  const [whole, fraction = ''] = raw.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2))
}

function computeServerFingerprint(
  eventId: number,
  body: Record<string, unknown>,
): string {
  const tickets = typeof body.tickets === 'number' ? body.tickets : 0
  const price =
    typeof body.expected_ticket_price === 'string' || typeof body.expected_ticket_price === 'number'
      ? normalizePriceUnits(body.expected_ticket_price)
      : null
  const venue = typeof body.expected_venue === 'string' ? body.expected_venue : null
  const startsAt =
    typeof body.expected_starts_at === 'string'
      ? new Date(Date.parse(body.expected_starts_at)).toISOString()
      : null
  return JSON.stringify([eventId, tickets, price, venue, startsAt])
}

function createInitialEvent(overrides?: Partial<MockRecoveryEvent>): MockRecoveryEvent {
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

function createDeferred<T>() {
  let resolvePromise: (value: T) => void = () => {}
  let rejectPromise: (reason?: unknown) => void = () => {}
  const promise = new Promise<T>((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  return {
    promise,
    resolve: resolvePromise,
    reject: rejectPromise,
  }
}

function createRecoveryMockServer(options?: {
  accounts?: Record<string, string | string[]>
  initialEvents?: MockRecoveryEvent[]
  onBook?: (ctx: {
    callNumber: number
    eventId: number
    customerEmail: string
    headers: Headers
    idempotencyKey: string | null
    body: Record<string, unknown>
    events: MockRecoveryEvent[]
    setEvents: (next: MockRecoveryEvent[]) => void
    commitBooking: () => { id: number }
    runDefaultBooking: () => Response
  }) => Promise<Response> | Response
}) {
  let events: MockRecoveryEvent[] = (options?.initialEvents ?? [createInitialEvent()]).map((e) => ({
    ...e,
  }))
  const loginCounts = new Map<string, number>()
  const tokenToEmail = new Map<string, string>()

  const accountConfig = options?.accounts ?? {
    'customer@example.com': ['token-session-1', 'token-session-2', 'token-session-3'],
  }

  for (const [accountEmail, tokenOrList] of Object.entries(accountConfig)) {
    const tokenList = Array.isArray(tokenOrList) ? tokenOrList : [tokenOrList]
    for (const token of tokenList) {
      tokenToEmail.set(token, accountEmail)
    }
  }

  let nextBookingId = 800
  let bookCallCount = 0
  const calls: FetchCall[] = []
  const idempotencyStore = new Map<string, StoredIdempotentRecord>()
  const bookingsByCustomer = new Map<string, MockBookingRecord[]>()

  function resolveCustomerEmail(headers: Headers): string | null {
    const authHeader = headers.get('authorization') ?? ''
    const match = /^Bearer\s+(.+)$/i.exec(authHeader)
    if (!match) {
      return null
    }
    return tokenToEmail.get(match[1]) ?? null
  }

  function persistBooking(
    customerEmail: string,
    eventId: number,
    idempotencyKey: string | null,
    body: Record<string, unknown>,
  ): { id: number } {
    nextBookingId += 1
    const bookingId = nextBookingId
    const tickets = typeof body.tickets === 'number' ? body.tickets : 1
    const target = events.find((item) => item.id === eventId) ?? null
    const unitUnits = target !== null ? normalizePriceUnits(target.ticket_price) : 0
    const totalPrice = ((unitUnits * tickets) / 100).toFixed(2)

    if (target !== null) {
      events = events.map((item) =>
        item.id === eventId
          ? { ...item, seats_available: Math.max(0, item.seats_available - tickets) }
          : item,
      )
    }

    const existingBookings = bookingsByCustomer.get(customerEmail) ?? []
    bookingsByCustomer.set(customerEmail, [
      {
        id: bookingId,
        event_id: eventId,
        tickets,
        total_price: totalPrice,
        booked_at: new Date().toISOString(),
        status: 'confirmed',
      },
      ...existingBookings,
    ])

    if (idempotencyKey !== null) {
      const fingerprint = computeServerFingerprint(eventId, body)
      idempotencyStore.set(`${customerEmail}::${idempotencyKey}`, { fingerprint, bookingId })
    }

    return { id: bookingId }
  }

  function executeStandardBooking(
    customerEmail: string,
    eventId: number,
    idempotencyKey: string | null,
    body: Record<string, unknown>,
  ): Response {
    const fingerprint = computeServerFingerprint(eventId, body)
    if (idempotencyKey !== null) {
      const replay = idempotencyStore.get(`${customerEmail}::${idempotencyKey}`)
      if (replay !== undefined) {
        if (replay.fingerprint !== fingerprint) {
          return new Response(
            JSON.stringify({
              detail: 'Idempotency-Key was already used for a different booking request',
            }),
            { status: 409, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(JSON.stringify({ id: replay.bookingId }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
    }

    const target = events.find((item) => item.id === eventId)
    if (target === undefined) {
      return new Response(JSON.stringify({ detail: 'Event not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (target.release_status === 'scheduled') {
      return new Response(JSON.stringify({ detail: 'Ticket sales have not opened yet' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const venueMismatch =
      typeof body.expected_venue === 'string' && body.expected_venue !== target.venue
    const timeMismatch =
      typeof body.expected_starts_at === 'string' &&
      Date.parse(body.expected_starts_at) !== Date.parse(target.starts_at)

    if (venueMismatch || timeMismatch) {
      return new Response(JSON.stringify({ detail: 'Event details have changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      body.expected_ticket_price !== undefined &&
      normalizePriceUnits(String(body.expected_ticket_price)) !==
        normalizePriceUnits(target.ticket_price)
    ) {
      return new Response(JSON.stringify({ detail: 'Ticket price has changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (Date.parse(target.starts_at) <= Date.now()) {
      return new Response(JSON.stringify({ detail: 'Event has already started' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const tickets = typeof body.tickets === 'number' ? body.tickets : 1
    if (tickets > target.seats_available) {
      return new Response(JSON.stringify({ detail: 'Not enough seats available' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const committed = persistBooking(customerEmail, eventId, idempotencyKey, body)
    return new Response(JSON.stringify(committed), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    calls.push([input, init])
    const requestUrl = getRequestUrl(input)
    const [pathname, rawQuery = ''] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = getCallHeaders([input, init])

    if (pathname === '/api/auth/login' && method === 'POST') {
      const parsed =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as { email?: string }) : {}
      const loginEmail = parsed.email ?? 'customer@example.com'
      const configured = accountConfig[loginEmail] ?? `token-${loginEmail}`
      const tokenList = Array.isArray(configured) ? configured : [configured]
      const index = loginCounts.get(loginEmail) ?? 0
      loginCounts.set(loginEmail, index + 1)
      const accessToken = tokenList[Math.min(index, tokenList.length - 1)]
      tokenToEmail.set(accessToken, loginEmail)
      return new Response(JSON.stringify({ access_token: accessToken, token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    const customerEmail = resolveCustomerEmail(headers)
    if (customerEmail === null) {
      return new Response(JSON.stringify({ detail: 'Not authenticated' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: customerEmail, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify(events), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events/search' && method === 'GET') {
      const params = new URLSearchParams(rawQuery)
      const nameQuery = (params.get('name') ?? '').trim().toLowerCase()
      const categoryQuery = (params.get('category') ?? '').trim().toLowerCase()
      const filtered = events.filter((event) => {
        if (nameQuery && !event.name.toLowerCase().includes(nameQuery)) {
          return false
        }
        if (categoryQuery && event.category.toLowerCase() !== categoryQuery) {
          return false
        }
        return true
      })
      return new Response(JSON.stringify(filtered), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/bookings/me' && method === 'GET') {
      return new Response(JSON.stringify(bookingsByCustomer.get(customerEmail) ?? []), {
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
      const idempotencyKey = headers.get('idempotency-key')

      if (options?.onBook !== undefined) {
        return await options.onBook({
          callNumber: bookCallCount,
          eventId,
          customerEmail,
          headers,
          idempotencyKey,
          body: parsedBody,
          events,
          setEvents: (next) => {
            events = next.map((e) => ({ ...e }))
          },
          commitBooking: () => persistBooking(customerEmail, eventId, idempotencyKey, parsedBody),
          runDefaultBooking: () =>
            executeStandardBooking(customerEmail, eventId, idempotencyKey, parsedBody),
        })
      }

      return executeStandardBooking(customerEmail, eventId, idempotencyKey, parsedBody)
    }

    return new Response(JSON.stringify({ detail: `Unhandled ${method} ${requestUrl}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  return {
    getCalls: () => [...calls],
    getBookCalls: () =>
      calls.filter(([input, init]) => {
        const pathname = getRequestUrl(input).split('?')[0]
        const method = (init?.method ?? 'GET').toUpperCase()
        return /^\/api\/events\/\d+\/book$/.test(pathname) && method === 'POST'
      }),
    setEvents(next: MockRecoveryEvent[]) {
      events = next.map((e) => ({ ...e }))
    },
    getBookingsFor(email: string) {
      return bookingsByCustomer.get(email) ?? []
    },
  }
}

async function signInAndLoadDashboard(options?: { email?: string; password?: string }) {
  const email = options?.email ?? 'customer@example.com'
  const password = options?.password ?? 'correct-horse-battery-staple'

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  await screen.findByRole('heading', { name: /upcoming events/i })
}

async function openDrawerAndSubmitBooking(options?: { eventName?: string; tickets?: number }) {
  const eventName = options?.eventName ?? 'Hyderabad Midnight Music Festival'
  const cardHeading = await screen.findByRole('heading', { name: eventName })
  const card = cardHeading.closest<HTMLElement>('article, li')
  expect(card).not.toBeNull()
  if (!card) {
    throw new Error(`Expected card for ${eventName}`)
  }

  fireEvent.click(within(card).getByRole('button', { name: /^book now$/i }))

  const drawer = await screen.findByRole('dialog')
  if (options?.tickets !== undefined && options.tickets !== 1) {
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), {
      target: { value: String(options.tickets) },
    })
  }
  fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))
  return drawer
}

async function findRecoveryButton(): Promise<HTMLElement> {
  return screen.findByRole('button', {
    name: /^(?:retry|resume|recover|complete|try again)\b/i,
  })
}

function queryRecoveryButton(): HTMLElement | null {
  return screen.queryByRole('button', {
    name: /^(?:retry|resume|recover|complete|try again)\b/i,
  })
}

function collectAllStorageValues(): Array<{ area: string; key: string; value: string }> {
  const entries: Array<{ area: string; key: string; value: string }> = []
  for (const [area, storage] of [
    ['localStorage', window.localStorage],
    ['sessionStorage', window.sessionStorage],
  ] as const) {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key !== null) {
        entries.push({ area, key, value: storage.getItem(key) ?? '' })
      }
    }
  }
  return entries
}

test('1. recovers a server-committed booking after lost response, browser refresh, and re-authentication', async () => {
  let committedBookingId = 0
  const server = createRecoveryMockServer({
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedBookingId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const initialApp = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 3 })
  await within(drawer).findByRole('alert')
  expect(server.getBookCalls()).toHaveLength(1)

  // Simulate full browser reload & fresh customer authentication
  initialApp.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  expect(server.getBookCalls()).toHaveLength(1)

  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })

  const [firstCall, recoveryCall] = server.getBookCalls()
  const originalKey = expectValidIdempotencyKey(firstCall)
  const recoveryKey = expectValidIdempotencyKey(recoveryCall)
  expect(recoveryKey).toBe(originalKey)
  expect(getCallHeaders(recoveryCall).get('authorization')).toBe('Bearer token-session-2')
  expect(getCallBodyJson(recoveryCall)).toEqual(getCallBodyJson(firstCall))

  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedBookingId))
})

test('2. preserves original quantity, expected_ticket_price, expected_venue, and expected_starts_at across refresh', async () => {
  const customEvent = createInitialEvent({
    id: 42,
    name: 'Deccan Acoustic Sunset',
    venue: 'Shilpakala Vedika, Hyderabad',
    starts_at: '2035-11-20T14:30:00+00:00',
    ticket_price: '1249.50',
  })
  const server = createRecoveryMockServer({
    initialEvents: [customEvent],
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        commitBooking()
        return new Response(JSON.stringify({ detail: 'Gateway timeout' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return runDefaultBooking()
    },
  })

  const initialApp = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({
    eventName: 'Deccan Acoustic Sunset',
    tickets: 4,
  })
  await within(drawer).findByRole('alert')

  initialApp.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  expect(retryButton.closest('section, [role="region"], [role="alert"], div')?.textContent).toMatch(
    /4\b/,
  )
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })

  const [firstCall, recoveryCall] = server.getBookCalls()
  expect(expectValidIdempotencyKey(recoveryCall)).toBe(expectValidIdempotencyKey(firstCall))
  expect(getCallBodyJson(recoveryCall)).toEqual({
    tickets: 4,
    expected_ticket_price: '1249.50',
    expected_venue: 'Shilpakala Vedika, Hyderabad',
    expected_starts_at: '2035-11-20T14:30:00+00:00',
  })
})

test('3. replays the exact original request even when an admin updates venue, schedule, and price before recovery', async () => {
  let committedBookingId = 0
  const initialEvent = createInitialEvent({
    venue: 'Old City Hall, Hyderabad',
    starts_at: '2035-12-31T16:30:00+00:00',
    ticket_price: '1499.00',
  })
  const server = createRecoveryMockServer({
    initialEvents: [initialEvent],
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedBookingId = commitBooking().id
        return Promise.reject(new TypeError('Network dropped'))
      }
      return runDefaultBooking()
    },
  })

  const initialApp = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 3 })
  await within(drawer).findByRole('alert')

  // Admin edits venue, schedule, and price after the lost response
  server.setEvents([
    {
      ...initialEvent,
      venue: 'LB Stadium Revised, Hyderabad',
      starts_at: '2036-02-01T18:00:00+00:00',
      ticket_price: '2199.00',
    },
  ])

  initialApp.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  await screen.findByText('LB Stadium Revised, Hyderabad')
  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })

  const [firstCall, recoveryCall] = server.getBookCalls()
  expect(expectValidIdempotencyKey(recoveryCall)).toBe(expectValidIdempotencyKey(firstCall))
  expect(getCallBodyJson(recoveryCall)).toEqual({
    tickets: 3,
    expected_ticket_price: '1499.00',
    expected_venue: 'Old City Hall, Hyderabad',
    expected_starts_at: '2035-12-31T16:30:00+00:00',
  })

  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedBookingId))
})

test('4a. recovery remains accessible when the event subsequently sells out', async () => {
  let committedId = 0
  const initialEvent = createInitialEvent({ seats_available: 3 })
  const server = createRecoveryMockServer({
    initialEvents: [initialEvent],
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  server.setEvents([{ ...initialEvent, seats_available: 0 }])

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  expect(expectValidIdempotencyKey(server.getBookCalls()[1])).toBe(
    expectValidIdempotencyKey(server.getBookCalls()[0]),
  )
  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedId))
})

test('4b. recovery remains accessible when the event becomes scheduled before recovery', async () => {
  let committedId = 0
  const initialEvent = createInitialEvent({ release_status: 'released', booking_opens_at: null })
  const server = createRecoveryMockServer({
    initialEvents: [initialEvent],
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  server.setEvents([
    {
      ...initialEvent,
      release_status: 'scheduled',
      booking_opens_at: '2035-12-01T10:00:00+00:00',
    },
  ])

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedId))
})

test('4c. recovery remains accessible when active discovery filters exclude the event', async () => {
  let committedId = 0
  const musicEvent = createInitialEvent({ id: 42, category: 'music' })
  const techEvent = createInitialEvent({
    id: 88,
    event_code: 'EVT-TECH-88',
    name: 'Hyderabad Cloud Meetup',
    category: 'tech',
  })
  const server = createRecoveryMockServer({
    initialEvents: [musicEvent, techEvent],
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({
    eventName: 'Hyderabad Midnight Music Festival',
    tickets: 2,
  })
  await within(drawer).findByRole('alert')

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  // Apply filter excluding the music event
  fireEvent.click(screen.getByRole('button', { name: /^tech$/i }))
  await waitFor(() => {
    expect(screen.queryByRole('heading', { name: 'Hyderabad Midnight Music Festival' })).toBeNull()
  })

  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedId))
})

test('4d. recovery remains accessible when the event is no longer returned by the catalog', async () => {
  let committedId = 0
  const server = createRecoveryMockServer({
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  server.setEvents([])

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  expect(await screen.findByText(/no upcoming events yet/i)).toBeTruthy()
  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedId))
})

test('5. never automatically submits a booking after browser refresh or sign-in', async () => {
  const server = createRecoveryMockServer({
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        commitBooking()
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')
  expect(server.getBookCalls()).toHaveLength(1)

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  await findRecoveryButton()
  await Promise.resolve()
  await Promise.resolve()

  expect(server.getBookCalls()).toHaveLength(1)
  expect(screen.queryByRole('status')).toBeNull()
})

test('6. clears pending recovery state on completion and issues a fresh key for a subsequent booking', async () => {
  const server = createRecoveryMockServer({
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        commitBooking()
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  firstMount.unmount()
  const secondMount = render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await screen.findByRole('status')
  await waitFor(() => {
    expect(queryRecoveryButton()).toBeNull()
  })

  // A further refresh must not revive the completed recovery state
  secondMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()
  expect(queryRecoveryButton()).toBeNull()

  const freshDrawer = await openDrawerAndSubmitBooking({ tickets: 1 })
  expect((within(freshDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('1')

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(3)
  })
  const [originalCall, recoveredCall, deliberateNewCall] = server.getBookCalls()
  const originalKey = expectValidIdempotencyKey(originalCall)
  expect(expectValidIdempotencyKey(recoveredCall)).toBe(originalKey)
  expect(expectValidIdempotencyKey(deliberateNewCall)).not.toBe(originalKey)
})

test('7. prevents another customer from viewing pending details or reusing another account retry key', async () => {
  const server = createRecoveryMockServer({
    accounts: {
      'alice@example.com': ['alice-token-1', 'alice-token-2'],
      'bob@example.com': ['bob-token-1'],
    },
    onBook: ({ callNumber, customerEmail, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1 && customerEmail === 'alice@example.com') {
        commitBooking()
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard({ email: 'alice@example.com', password: 'alice-password' })
  const aliceDrawer = await openDrawerAndSubmitBooking({ tickets: 5 })
  await within(aliceDrawer).findByRole('alert')

  expect(collectAllStorageValues().length).toBeGreaterThan(0)
  const aliceKey = expectValidIdempotencyKey(server.getBookCalls()[0])

  // Refresh without logging out, then authenticate as Bob
  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard({ email: 'bob@example.com', password: 'bob-password' })

  expect(queryRecoveryButton()).toBeNull()

  const bobDrawer = await openDrawerAndSubmitBooking({ tickets: 1 })
  expect((within(bobDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('1')

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  const bobKey = expectValidIdempotencyKey(server.getBookCalls()[1])
  expect(bobKey).not.toBe(aliceKey)
})

test('8. clears pending recovery state completely upon explicit sign out', async () => {
  const server = createRecoveryMockServer({
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        commitBooking()
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 3 })
  await within(drawer).findByRole('alert')

  // Verify recovery persisted across refresh prior to logout
  firstMount.unmount()
  const secondMount = render(<App />)
  await signInAndLoadDashboard()
  expect(await findRecoveryButton()).toBeTruthy()

  // Explicit logout must clear persisted recovery state
  fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
  fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))
  await screen.findByRole('heading', { name: /sign in to your account/i })

  secondMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  expect(queryRecoveryButton()).toBeNull()

  const postLogoutDrawer = await openDrawerAndSubmitBooking({ tickets: 1 })
  expect((within(postLogoutDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe(
    '1',
  )

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  expect(expectValidIdempotencyKey(server.getBookCalls()[1])).not.toBe(
    expectValidIdempotencyKey(server.getBookCalls()[0]),
  )
})

test('9. handles malformed stored recovery data and unavailable storage safely without crashing', async () => {
  // Part A: corrupted entries in localStorage and sessionStorage
  window.localStorage.setItem('booking_recovery_corrupt', '{invalid-json')
  window.localStorage.setItem('event_booking_pending', '{"__proto__":{"polluted":"yes"},"tickets":-9}')
  window.sessionStorage.setItem('booking_recovery_corrupt', '[1, 2, "bad"]')

  const server = createRecoveryMockServer({
    onBook: ({ callNumber, runDefaultBooking }) => {
      if (callNumber === 1) {
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  render(<App />)
  await signInAndLoadDashboard()
  expect(queryRecoveryButton()).toBeNull()

  // Part B: unavailable/throwing Storage API still allows in-session ambiguous retry cleanly
  const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Blocked by privacy policy', 'SecurityError')
  })
  const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError')
  })
  const removeSpy = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Blocked by privacy policy', 'SecurityError')
  })

  try {
    const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
    await within(drawer).findByRole('alert')

    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(server.getBookCalls()).toHaveLength(2)
    })
    expect(expectValidIdempotencyKey(server.getBookCalls()[1])).toBe(
      expectValidIdempotencyKey(server.getBookCalls()[0]),
    )
    expect(await screen.findByRole('status')).toBeTruthy()
  } finally {
    getSpy.mockRestore()
    setSpy.mockRestore()
    removeSpy.mockRestore()
  }

  expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined()
})

test('10. preserves recovery after HTTP 503 and clears pending intent after definitive rejection', async () => {
  const server = createRecoveryMockServer({
    onBook: ({ callNumber, runDefaultBooking }) => {
      if (callNumber === 1) {
        return new Response(JSON.stringify({ detail: 'Service unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (callNumber === 2) {
        return new Response(JSON.stringify({ detail: 'Not enough seats available' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (callNumber === 3) {
        return new Response(JSON.stringify({ detail: 'Event not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return runDefaultBooking()
    },
  })

  // HTTP 503 ambiguous failure preserves pending recovery across refresh
  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  firstMount.unmount()
  const secondMount = render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  await waitFor(() => {
    expect(queryRecoveryButton()).toBeNull()
  })

  // Definitive 409 clears recovery so a refresh does not bring it back
  secondMount.unmount()
  const thirdMount = render(<App />)
  await signInAndLoadDashboard()
  expect(queryRecoveryButton()).toBeNull()

  // Initial definitive 404 also does not leave recovery state across refresh
  await openDrawerAndSubmitBooking({ tickets: 1 })
  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(3)
  })
  await screen.findByRole('alert')

  thirdMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()
  expect(queryRecoveryButton()).toBeNull()
})

test('11. blocks duplicate recovery submissions while a recovery request is already pending', async () => {
  const deferredRecoveryResponse = createDeferred<Response>()
  let committedId = 0

  const server = createRecoveryMockServer({
    onBook: ({ callNumber, commitBooking }) => {
      if (callNumber === 1) {
        committedId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return deferredRecoveryResponse.promise
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard()

  const retryButton = await findRecoveryButton()
  fireEvent.click(retryButton)
  fireEvent.click(retryButton)

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  expect((retryButton as HTMLButtonElement).disabled).toBe(true)

  deferredRecoveryResponse.resolve(
    new Response(JSON.stringify({ id: committedId }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    }),
  )

  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedId))
  expect(server.getBookCalls()).toHaveLength(2)
})

test('12. persists recovery metadata without storing passwords or bearer tokens in browser storage', async () => {
  const secretPassword = 'ultra-secret-customer-password-123!'
  const secretToken1 = 'secret-bearer-jwt-token-session-alpha-987654'
  const secretToken2 = 'secret-bearer-jwt-token-session-beta-112233'

  const server = createRecoveryMockServer({
    accounts: {
      'customer@example.com': [secretToken1, secretToken2],
    },
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        commitBooking()
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      return runDefaultBooking()
    },
  })

  const firstMount = render(<App />)
  await signInAndLoadDashboard({ password: secretPassword })
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  const entriesBeforeRefresh = collectAllStorageValues()
  expect(entriesBeforeRefresh.length).toBeGreaterThan(0)
  for (const entry of entriesBeforeRefresh) {
    const combined = `${entry.key} ${entry.value}`
    expect(combined).not.toContain(secretPassword)
    expect(combined).not.toContain(secretToken1)
    expect(combined).not.toContain(secretToken2)
    expect(combined).not.toMatch(/\bbearer\b/i)
    expect(combined).not.toMatch(/access[_-]?token/i)
    expect(combined).not.toMatch(/password/i)
  }

  firstMount.unmount()
  render(<App />)
  await signInAndLoadDashboard({ password: secretPassword })
  await findRecoveryButton()

  for (const entry of collectAllStorageValues()) {
    const combined = `${entry.key} ${entry.value}`
    expect(combined).not.toContain(secretPassword)
    expect(combined).not.toContain(secretToken1)
    expect(combined).not.toContain(secretToken2)
    expect(combined).not.toMatch(/\bbearer\b/i)
    expect(combined).not.toMatch(/access[_-]?token/i)
    expect(combined).not.toMatch(/password/i)
  }

  fireEvent.click(await findRecoveryButton())
  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(2)
  })
  expect(await screen.findByRole('status')).toBeTruthy()
})

test('13. preserves ambiguous recovery across 401 session expiration while clearing fresh unsubmitted attempts', async () => {
  let committedId = 0

  const server = createRecoveryMockServer({
    accounts: {
      'customer@example.com': ['token-1', 'token-2', 'token-3'],
    },
    onBook: ({ callNumber, commitBooking, runDefaultBooking }) => {
      if (callNumber === 1) {
        committedId = commitBooking().id
        return Promise.reject(new TypeError('Failed to fetch'))
      }
      if (callNumber === 2) {
        return new Response(JSON.stringify({ detail: 'Not authenticated' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (callNumber === 4) {
        return new Response(JSON.stringify({ detail: 'Not authenticated' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return runDefaultBooking()
    },
  })

  // Step 1: initial booking fails ambiguously, then recovery retry encounters 401 session expiry
  render(<App />)
  await signInAndLoadDashboard()
  const drawer = await openDrawerAndSubmitBooking({ tickets: 2 })
  await within(drawer).findByRole('alert')

  fireEvent.click(within(drawer).getByRole('button', { name: /^cancel$/i }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  fireEvent.click(await findRecoveryButton())
  await screen.findByRole('heading', { name: /sign in to your account/i })
  expect(screen.getByRole('alert').textContent).toMatch(/session expired/i)

  // Step 2: re-authenticating preserves ambiguous recovery and completes with exact original key
  await signInAndLoadDashboard()
  fireEvent.click(await findRecoveryButton())

  await waitFor(() => {
    expect(server.getBookCalls()).toHaveLength(3)
  })
  const confirmation = await screen.findByRole('status')
  expect(confirmation.textContent).toContain(String(committedId))

  const [initialCall, expiredRetryCall, finalRecoveryCall] = server.getBookCalls()
  const originalKey = expectValidIdempotencyKey(initialCall)
  expect(expectValidIdempotencyKey(expiredRetryCall)).toBe(originalKey)
  expect(expectValidIdempotencyKey(finalRecoveryCall)).toBe(originalKey)
  expect(finalRecoveryCall[1]?.body).toBe(initialCall[1]?.body)
  expect(server.getBookingsFor('customer@example.com')).toHaveLength(1)

  // Step 3: a fresh unsubmitted in-flight booking hitting 401 clears cleanly without false recovery
  await openDrawerAndSubmitBooking({ tickets: 1 })
  await screen.findByRole('heading', { name: /sign in to your account/i })

  await signInAndLoadDashboard()
  expect(queryRecoveryButton()).toBeNull()
})
