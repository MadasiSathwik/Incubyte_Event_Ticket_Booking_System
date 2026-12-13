import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

interface MockEventRecord {
  id: number
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string
  seats_available: number
}

function makeDefaultEvents(): MockEventRecord[] {
  return [
    {
      id: 42,
      event_code: 'EVT-HYD-42',
      name: 'Hyderabad Jazz Night',
      venue: 'City Hall',
      category: 'music',
      starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '249.50',
      seats_available: 10,
    },
    {
      id: 88,
      event_code: 'EVT-TECH-88',
      name: 'Tech Meetup',
      venue: 'Innovation Hub',
      category: 'tech',
      starts_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '150.00',
      seats_available: 8,
    },
  ]
}

function createDeferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
} {
  let resolvePromise: (value: T) => void = () => {}
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve
  })
  return { promise, resolve: resolvePromise }
}

function getRequestUrl(input: RequestInfo | URL): string {
  return typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
}

type FetchCall = Parameters<typeof fetch>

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

function getHeaderIgnoreCase(headers: HeadersInit | undefined, headerName: string): string | null {
  return new Headers(headers).get(headerName)
}

function expectValidIdempotencyKey(call: FetchCall): string {
  const key = getCallHeaders(call).get('Idempotency-Key')
  expect(typeof key).toBe('string')
  expect(key).not.toBeNull()
  const value = key ?? ''
  expect(value.length).toBeGreaterThanOrEqual(1)
  expect(value.length).toBeLessThanOrEqual(128)
  expect(value.trim().length).toBeGreaterThan(0)
  return value
}

function mockIdempotentBookingFetch(options?: {
  initialEvents?: MockEventRecord[]
  accounts?: Record<string, string>
  onBook?: (context: {
    callIndex: number
    eventId: number
    body: Record<string, unknown>
    headers: Headers
    events: MockEventRecord[]
    setEvents: (nextEvents: MockEventRecord[]) => void
  }) => Promise<Response> | Response
}) {
  let events = (options?.initialEvents ?? [makeDefaultEvents()[0]]).map((event) => ({ ...event }))
  const accounts = options?.accounts ?? {
    'attendee@example.com': 'fictional-customer-token',
  }
  const tokenToEmail = new Map<string, string>(
    Object.entries(accounts).map(([accountEmail, token]) => [token, accountEmail]),
  )
  let bookCallCount = 0

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname, rawQuery = ''] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      const parsed =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as { email?: string }) : {}
      const loginEmail = parsed.email ?? 'attendee@example.com'
      const token = accounts[loginEmail] ?? 'fictional-customer-token'
      return new Response(JSON.stringify({ access_token: token, token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const authHeader = getHeaderIgnoreCase(init?.headers, 'Authorization') ?? ''
      const bearerToken = authHeader.replace(/^Bearer\s+/i, '')
      const resolvedEmail = tokenToEmail.get(bearerToken) ?? 'attendee@example.com'
      return new Response(JSON.stringify({ email: resolvedEmail, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    if (pathname === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify(events), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events/search' && method === 'GET') {
      const params = new URLSearchParams(rawQuery)
      const nameFilter = (params.get('name') ?? '').trim().toLowerCase()
      const filtered = nameFilter
        ? events.filter((event) => event.name.toLowerCase().includes(nameFilter))
        : events
      return new Response(JSON.stringify(filtered), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/bookings/me' && method === 'GET') {
      return new Response(JSON.stringify([]), {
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
      const requestHeaders = getCallHeaders([input, init])

      if (options?.onBook) {
        return options.onBook({
          callIndex: bookCallCount,
          eventId,
          body: parsedBody,
          headers: requestHeaders,
          events,
          setEvents: (nextEvents) => {
            events = nextEvents
          },
        })
      }

      const bookedTickets = typeof parsedBody.tickets === 'number' ? parsedBody.tickets : 1
      events = events.map((event) =>
        event.id === eventId
          ? { ...event, seats_available: Math.max(0, event.seats_available - bookedTickets) }
          : event,
      )
      return new Response(JSON.stringify({ id: 700 + bookCallCount }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

function findBookCalls(
  fetchMock: ReturnType<typeof mockIdempotentBookingFetch>,
  eventId?: number,
) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const pathname = getRequestUrl(input).split('?')[0]
    const method = (init?.method ?? 'GET').toUpperCase()
    if (method !== 'POST') {
      return false
    }
    if (eventId !== undefined) {
      return pathname === `/api/events/${eventId}/book`
    }
    return /^\/api\/events\/\d+\/book$/.test(pathname)
  })
}

async function signInCustomer(email = 'attendee@example.com', password = 'correct-horse-battery-staple') {
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }))
  await screen.findByRole('heading', { name: /^upcoming events$/i })
}

async function openBookingDrawerForEvent(eventName: string) {
  const heading = await screen.findByRole('heading', { name: eventName })
  const container = heading.closest<HTMLElement>('li, article')
  expect(container).not.toBeNull()
  if (!container) {
    throw new Error(`Expected ${eventName} heading inside an event container`)
  }
  fireEvent.click(within(container).getByRole('button', { name: /^book now$/i }))
  return screen.findByRole('dialog')
}

test('1. sends a nonempty Idempotency-Key header within backend limit alongside Authorization and Content-Type', async () => {
  const accessToken = 'fictional-idempotency-header-token'
  const fetchMock = mockIdempotentBookingFetch({
    accounts: { 'attendee@example.com': accessToken },
  })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })

    const firstCall = findBookCalls(fetchMock, 42)[0]
    const headers = getCallHeaders(firstCall)
    expect(headers.get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(headers.get('content-type')).toMatch(/application\/json/i)
    const idempotencyKey = expectValidIdempotencyKey(firstCall)
    expect(idempotencyKey.length).toBeLessThanOrEqual(128)
  } finally {
    fetchMock.mockRestore()
  }
})

test('2. preserves the existing JSON booking payload including tickets and expected_ticket_price', async () => {
  const initialEvents = [makeDefaultEvents()[0]]
  const fetchMock = mockIdempotentBookingFetch({ initialEvents })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })

    const [, bookOptions] = findBookCalls(fetchMock, 42)[0]
    expect(typeof bookOptions?.body).toBe('string')
    expect(JSON.parse(String(bookOptions?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '249.50',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b701\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('3. manual retry after a network failure reuses the exact same Idempotency-Key', async () => {
  const fetchMock = mockIdempotentBookingFetch({
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 702 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(drawer).findByRole('alert')

    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const firstKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[0])
    const retryKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[1])
    expect(retryKey).toBe(firstKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b702\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('4. manual retry after HTTP 503 reuses the same Idempotency-Key for the unchanged purchase', async () => {
  const fetchMock = mockIdempotentBookingFetch({
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Booking service temporarily unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 703 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(drawer).findByRole('alert')

    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const firstKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[0])
    const retryKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[1])
    expect(retryKey).toBe(firstKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b703\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('5. completed booking followed by a new intentional purchase generates a different Idempotency-Key for the same event and quantity', async () => {
  const fetchMock = mockIdempotentBookingFetch()

  try {
    render(<App />)
    await signInCustomer()

    const firstDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(firstDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect((await screen.findByRole('status')).textContent).toMatch(/\b701\b/)

    const secondDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(secondDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(secondDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const firstKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[0])
    const secondKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[1])
    expect(secondKey).not.toBe(firstKey)
    expect((await screen.findByRole('status')).textContent).toMatch(/\b702\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('6. changing ticket quantity before resubmission generates a new Idempotency-Key', async () => {
  const initialEvents = [makeDefaultEvents()[0]]
  const fetchMock = mockIdempotentBookingFetch({
    initialEvents,
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Service unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 705 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(drawer).findByRole('alert')

    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '3' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, secondCall] = findBookCalls(fetchMock, 42)
    expect(JSON.parse(String(firstCall[1]?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '249.50',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })
    expect(JSON.parse(String(secondCall[1]?.body))).toEqual({
      tickets: 3,
      expected_ticket_price: '249.50',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })

    const firstKey = expectValidIdempotencyKey(firstCall)
    const updatedQuantityKey = expectValidIdempotencyKey(secondCall)
    expect(updatedQuantityKey).not.toBe(firstKey)
  } finally {
    fetchMock.mockRestore()
  }
})

test('7. booking a different event generates a different Idempotency-Key', async () => {
  const fetchMock = mockIdempotentBookingFetch({
    initialEvents: makeDefaultEvents(),
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Temporary gateway timeout' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 706 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const jazzDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(jazzDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(jazzDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(jazzDrawer).findByRole('alert')

    fireEvent.click(within(jazzDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    const techDrawer = await openBookingDrawerForEvent('Tech Meetup')
    fireEvent.change(within(techDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(techDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 88)).toHaveLength(1)
    })

    const jazzKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 42)[0])
    const techKey = expectValidIdempotencyKey(findBookCalls(fetchMock, 88)[0])
    expect(techKey).not.toBe(jazzKey)
  } finally {
    fetchMock.mockRestore()
  }
})

test('8. price change stops automatic retry and explicit confirmation submits a new Idempotency-Key with revised expected_ticket_price', async () => {
  const initialEvents = [makeDefaultEvents()[0]]
  const fetchMock = mockIdempotentBookingFetch({
    initialEvents,
    onBook: ({ body, events, setEvents }) => {
      if (body.expected_ticket_price === '399.00') {
        return new Response(JSON.stringify({ id: 73 }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      setEvents(events.map((event) => ({ ...event, ticket_price: '399.00' })))
      return new Response(JSON.stringify({ detail: 'Ticket price has changed' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })

    const priceDialog = await screen.findByRole('dialog', { name: /ticket price changed/i })
    expect(findBookCalls(fetchMock, 42)).toHaveLength(1)

    fireEvent.click(within(priceDialog).getByRole('button', { name: /^confirm new price$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, confirmCall] = findBookCalls(fetchMock, 42)
    expect(JSON.parse(String(firstCall[1]?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '249.50',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })
    expect(JSON.parse(String(confirmCall[1]?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '399.00',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })

    const staleKey = expectValidIdempotencyKey(firstCall)
    const confirmedKey = expectValidIdempotencyKey(confirmCall)
    expect(confirmedKey).not.toBe(staleKey)
  } finally {
    fetchMock.mockRestore()
  }
})

test('9. rapid repeated clicks while a booking request is pending produce only one POST /api/events/{id}/book', async () => {
  const deferredBooking = createDeferred<Response>()
  const fetchMock = mockIdempotentBookingFetch({
    onBook: () => deferredBooking.promise,
  })

  try {
    render(<App />)
    await signInCustomer()

    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })

    const bookButton = within(drawer).getByRole('button', { name: /^book$/i })
    fireEvent.click(bookButton)
    fireEvent.click(bookButton)
    fireEvent.click(bookButton)
    const form = bookButton.closest('form')
    if (form) {
      fireEvent.submit(form)
    }

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })

    deferredBooking.resolve(
      new Response(JSON.stringify({ id: 706 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b706\b/)
    expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
  } finally {
    deferredBooking.resolve(
      new Response(JSON.stringify({ detail: 'Cancelled' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fetchMock.mockRestore()
  }
})

test('10. signing out and signing in with another customer never reuses the previous account pending purchase key', async () => {
  const aliceEmail = 'alice@example.com'
  const bobEmail = 'bob@example.com'
  const aliceToken = 'fictional-alice-token'
  const bobToken = 'fictional-bob-token'

  const fetchMock = mockIdempotentBookingFetch({
    accounts: {
      [aliceEmail]: aliceToken,
      [bobEmail]: bobToken,
    },
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 707 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer(aliceEmail, 'alice-secret-passphrase')

    const aliceDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(aliceDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(aliceDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(aliceDrawer).findByRole('alert')

    fireEvent.click(within(aliceDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))
    await screen.findByRole('heading', { name: /sign in to your account/i })

    await signInCustomer(bobEmail, 'bob-secret-passphrase')

    const bobDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(bobDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(bobDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [aliceCall, bobCall] = findBookCalls(fetchMock, 42)
    expect(getHeaderIgnoreCase(aliceCall[1]?.headers, 'authorization')).toBe(`Bearer ${aliceToken}`)
    expect(getHeaderIgnoreCase(bobCall[1]?.headers, 'authorization')).toBe(`Bearer ${bobToken}`)

    const aliceKey = expectValidIdempotencyKey(aliceCall)
    const bobKey = expectValidIdempotencyKey(bobCall)
    expect(bobKey).not.toBe(aliceKey)
  } finally {
    fetchMock.mockRestore()
  }
})

test('11. does not attach Idempotency-Key to unrelated requests such as login, profile, event search, bookings, or logout', async () => {
  const fetchMock = mockIdempotentBookingFetch()

  try {
    render(<App />)
    await signInCustomer()
    await screen.findByText('Hyderabad Jazz Night')

    fireEvent.change(screen.getByLabelText(/^event name$/i), { target: { value: 'jazz' } })
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([input]) =>
          getRequestUrl(input).startsWith('/api/events/search'),
        ),
      ).toBe(true)
    })

    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await screen.findByRole('heading', { name: /my bookings/i })

    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^explore events$/i }))
    const drawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))
    await screen.findByRole('heading', { name: /sign in to your account/i })

    const nonBookingPathsSeen = new Set<string>()
    for (const call of fetchMock.mock.calls) {
      const [input] = call
      const pathname = getRequestUrl(input).split('?')[0]
      if (/^\/api\/events\/\d+\/book$/.test(pathname)) {
        continue
      }
      nonBookingPathsSeen.add(pathname)
      expect(getCallHeaders(call).get('Idempotency-Key')).toBeNull()
    }

    expect(nonBookingPathsSeen.has('/api/auth/login')).toBe(true)
    expect(nonBookingPathsSeen.has('/api/auth/me')).toBe(true)
    expect(nonBookingPathsSeen.has('/api/events')).toBe(true)
    expect(nonBookingPathsSeen.has('/api/events/search')).toBe(true)
    expect(nonBookingPathsSeen.has('/api/bookings/me')).toBe(true)
    expect(nonBookingPathsSeen.has('/api/auth/logout')).toBe(true)
  } finally {
    fetchMock.mockRestore()
  }
})
