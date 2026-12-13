import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.sessionStorage.clear()
  document.body.style.overflow = ''
})

type FetchCall = Parameters<typeof fetch>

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

interface MockBookingRecord {
  id: number
  event_id: number
  tickets: number
  total_price: string
  booked_at: string
  status: string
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

function getHeaderIgnoreCase(headers: HeadersInit | undefined, headerName: string): string | null {
  return new Headers(headers).get(headerName)
}

function expectValidIdempotencyKey(call: FetchCall): string {
  const headers = getCallHeaders(call)
  const key = headers.get('idempotency-key')
  expect(typeof key).toBe('string')
  expect(key).not.toBeNull()
  const value = key ?? ''
  expect(headers.get('Idempotency-Key')).toBe(value)
  expect(headers.get('IDEMPOTENCY-KEY')).toBe(value)
  expect(value.length).toBeGreaterThanOrEqual(1)
  expect(value.length).toBeLessThanOrEqual(128)
  expect(value.trim().length).toBeGreaterThan(0)
  return value
}

function mockNavigationIdempotencyFetch(options?: {
  initialEvents?: MockEventRecord[]
  accounts?: Record<string, string>
  onBook?: (context: {
    callIndex: number
    eventId: number
    body: Record<string, unknown>
    headers: Headers
    customerEmail: string
    events: MockEventRecord[]
    setEvents: (nextEvents: MockEventRecord[]) => void
    addBooking: (booking: MockBookingRecord) => void
  }) => Promise<Response> | Response
}) {
  let events = (options?.initialEvents ?? makeDefaultEvents()).map((event) => ({ ...event }))
  const accounts = options?.accounts ?? {
    'attendee@example.com': 'fictional-nav-customer-token',
  }
  const tokenToEmail = new Map<string, string>(
    Object.entries(accounts).map(([accountEmail, token]) => [token, accountEmail]),
  )
  const bookingsByCustomer = new Map<string, MockBookingRecord[]>()
  let bookCallCount = 0

  function resolveCustomerEmail(headers: Headers): string {
    const authHeader = headers.get('authorization') ?? ''
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '')
    return tokenToEmail.get(bearerToken) ?? 'attendee@example.com'
  }

  function addBookingForCustomer(customerEmail: string, booking: MockBookingRecord) {
    const current = bookingsByCustomer.get(customerEmail) ?? []
    bookingsByCustomer.set(customerEmail, [booking, ...current])
  }

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      const parsed =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as { email?: string }) : {}
      const loginEmail = parsed.email ?? 'attendee@example.com'
      const token = accounts[loginEmail] ?? 'fictional-nav-customer-token'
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

    if (pathname === '/api/bookings/me' && method === 'GET') {
      const requestHeaders = getCallHeaders([input, init])
      const customerEmail = resolveCustomerEmail(requestHeaders)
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
      const requestHeaders = getCallHeaders([input, init])
      const customerEmail = resolveCustomerEmail(requestHeaders)

      if (options?.onBook) {
        return options.onBook({
          callIndex: bookCallCount,
          eventId,
          body: parsedBody,
          headers: requestHeaders,
          customerEmail,
          events,
          setEvents: (nextEvents) => {
            events = nextEvents
          },
          addBooking: (booking) => addBookingForCustomer(customerEmail, booking),
        })
      }

      const bookingId = 800 + bookCallCount
      const bookedTickets = typeof parsedBody.tickets === 'number' ? parsedBody.tickets : 1
      const bookedEvent = events.find((event) => event.id === eventId)
      const totalMinorUnits =
        Math.round(Number(bookedEvent?.ticket_price ?? '0') * 100) * bookedTickets
      const formattedTotal = `${Math.floor(totalMinorUnits / 100)}.${String(totalMinorUnits % 100).padStart(2, '0')}`

      events = events.map((event) =>
        event.id === eventId
          ? { ...event, seats_available: Math.max(0, event.seats_available - bookedTickets) }
          : event,
      )
      addBookingForCustomer(customerEmail, {
        id: bookingId,
        event_id: eventId,
        tickets: bookedTickets,
        total_price: formattedTotal,
        booked_at: '2026-12-12T10:00:00+00:00',
        status: 'confirmed',
      })
      return new Response(JSON.stringify({ id: bookingId }), {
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
  fetchMock: ReturnType<typeof mockNavigationIdempotencyFetch>,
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

async function signInCustomer(
  email = 'attendee@example.com',
  password = 'correct-horse-battery-staple',
) {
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

async function navigateToMyBookings() {
  fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
  await screen.findByRole('heading', { name: /^my bookings$/i })
}

async function returnToExploreEvents(expectedEventHeading = 'Hyderabad Jazz Night') {
  fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^explore events$/i }))
  await screen.findByRole('heading', { name: /^upcoming events$/i })
  await screen.findByRole('heading', { name: expectedEventHeading })
}

test('1. manual retry after network failure and My Bookings navigation reuses exact original Idempotency-Key', async () => {
  const accessToken = 'fictional-network-nav-token'
  const fetchMock = mockNavigationIdempotencyFetch({
    accounts: { 'attendee@example.com': accessToken },
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 801 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const firstDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(firstDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(firstDrawer).findByRole('alert')

    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    expect(await screen.findByText(/you have no bookings yet\./i)).toBeTruthy()
    await returnToExploreEvents('Hyderabad Jazz Night')

    const retryDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(retryDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(retryDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, retryCall] = findBookCalls(fetchMock, 42)
    expect(getCallHeaders(firstCall).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(getCallHeaders(retryCall).get('authorization')).toBe(`Bearer ${accessToken}`)
    const originalKey = expectValidIdempotencyKey(firstCall)
    const retryKey = expectValidIdempotencyKey(retryCall)
    expect(retryKey).toBe(originalKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b801\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('2. manual retry after HTTP 503 and My Bookings navigation reuses exact original Idempotency-Key', async () => {
  const fetchMock = mockNavigationIdempotencyFetch({
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Booking service temporarily unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 802 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const firstDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(firstDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(firstDrawer).findByRole('alert')

    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    expect(await screen.findByText(/you have no bookings yet\./i)).toBeTruthy()
    await returnToExploreEvents('Hyderabad Jazz Night')

    const retryDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(retryDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(retryDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, retryCall] = findBookCalls(fetchMock, 42)
    const originalKey = expectValidIdempotencyKey(firstCall)
    const retryKey = expectValidIdempotencyKey(retryCall)
    expect(retryKey).toBe(originalKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b802\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('3. opening and closing the booking drawer preserves an unresolved purchase key', async () => {
  const fetchMock = mockNavigationIdempotencyFetch({
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Service unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 803 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const firstDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(firstDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(firstDrawer).findByRole('alert')

    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    const reopenedDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    expect((within(reopenedDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('2')
    fireEvent.click(within(reopenedDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, retryCall] = findBookCalls(fetchMock, 42)
    const firstKey = expectValidIdempotencyKey(firstCall)
    const retryKey = expectValidIdempotencyKey(retryCall)
    expect(retryKey).toBe(firstKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b803\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('4. successful booking followed by dashboard navigation and intentional new purchase generates a new key', async () => {
  const fetchMock = mockNavigationIdempotencyFetch()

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
    expect((await screen.findByRole('status')).textContent).toMatch(/\b801\b/)

    await navigateToMyBookings()
    expect(await screen.findByText(/#801/)).toBeTruthy()
    await returnToExploreEvents('Hyderabad Jazz Night')

    const secondDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(secondDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(secondDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, secondCall] = findBookCalls(fetchMock, 42)
    const firstKey = expectValidIdempotencyKey(firstCall)
    const secondKey = expectValidIdempotencyKey(secondCall)
    expect(secondKey).not.toBe(firstKey)
    expect((await screen.findByRole('status')).textContent).toMatch(/\b802\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('5. signing out and signing in with a different account discards previous pending purchase keys', async () => {
  const aliceEmail = 'alice@example.com'
  const bobEmail = 'bob@example.com'
  const aliceToken = 'fictional-nav-alice-token'
  const bobToken = 'fictional-nav-bob-token'

  const fetchMock = mockNavigationIdempotencyFetch({
    accounts: {
      [aliceEmail]: aliceToken,
      [bobEmail]: bobToken,
    },
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 806 }), {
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

    await navigateToMyBookings()
    await returnToExploreEvents('Hyderabad Jazz Night')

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
    expect(getCallHeaders(aliceCall).get('authorization')).toBe(`Bearer ${aliceToken}`)
    expect(getCallHeaders(bobCall).get('authorization')).toBe(`Bearer ${bobToken}`)

    const aliceKey = expectValidIdempotencyKey(aliceCall)
    const bobKey = expectValidIdempotencyKey(bobCall)
    expect(bobKey).not.toBe(aliceKey)
  } finally {
    fetchMock.mockRestore()
  }
})

test('6. changing ticket quantity or booking a different event uses a different key across navigation', async () => {
  const fetchMock = mockNavigationIdempotencyFetch({
    onBook: ({ callIndex }) => {
      if (callIndex <= 2) {
        return new Response(JSON.stringify({ detail: 'Booking gateway unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 807 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const initialDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(initialDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(initialDrawer).findByRole('alert')

    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    await returnToExploreEvents('Hyderabad Jazz Night')

    const changedQtyDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(changedQtyDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '3' },
    })
    fireEvent.click(within(changedQtyDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })
    await within(changedQtyDrawer).findByRole('alert')

    fireEvent.click(within(changedQtyDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    await returnToExploreEvents('Tech Meetup')

    const differentEventDrawer = await openBookingDrawerForEvent('Tech Meetup')
    fireEvent.change(within(differentEventDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '2' },
    })
    fireEvent.click(within(differentEventDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 88)).toHaveLength(1)
    })

    const [firstJazzCall, updatedQtyJazzCall] = findBookCalls(fetchMock, 42)
    const [techCall] = findBookCalls(fetchMock, 88)

    const initialKey = expectValidIdempotencyKey(firstJazzCall)
    const changedQtyKey = expectValidIdempotencyKey(updatedQtyJazzCall)
    const differentEventKey = expectValidIdempotencyKey(techCall)

    expect(changedQtyKey).not.toBe(initialKey)
    expect(differentEventKey).not.toBe(initialKey)
    expect(differentEventKey).not.toBe(changedQtyKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b807\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('7. navigating between customer views never automatically resubmits a booking request', async () => {
  const fetchMock = mockNavigationIdempotencyFetch({
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 808 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const firstDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    fireEvent.change(within(firstDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(firstDrawer).findByRole('alert')

    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    expect(await screen.findByText(/you have no bookings yet\./i)).toBeTruthy()
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    await returnToExploreEvents('Hyderabad Jazz Night')
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    await navigateToMyBookings()
    fireEvent.click(screen.getByRole('button', { name: /^back to events$/i }))
    await screen.findByRole('heading', { name: /^upcoming events$/i })
    await screen.findByRole('heading', { name: 'Hyderabad Jazz Night' })
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    const inspectedDrawer = await openBookingDrawerForEvent('Hyderabad Jazz Night')
    expect(findBookCalls(fetchMock)).toHaveLength(1)
    fireEvent.click(within(inspectedDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(findBookCalls(fetchMock)).toHaveLength(1)
  } finally {
    fetchMock.mockRestore()
  }
})

function makeMultiTicketEvents(): MockEventRecord[] {
  return [
    {
      id: 42,
      event_code: 'EVT-HYD-1499',
      name: 'Hyderabad Midnight Music Festival',
      venue: 'Gachibowli Stadium, Hyderabad',
      category: 'music',
      starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '1499.00',
      seats_available: 25,
    },
    {
      id: 88,
      event_code: 'EVT-TECH-88',
      name: 'Tech Meetup',
      venue: 'Innovation Hub',
      category: 'tech',
      starts_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '150.00',
      seats_available: 25,
    },
  ]
}

test('8. network failure restores pending quantity 19, price breakdown, total INR 28,481.00, and reuses Idempotency-Key across My Bookings navigation', async () => {
  const initialEvents = makeMultiTicketEvents()
  const fetchMock = mockNavigationIdempotencyFetch({
    initialEvents,
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 901 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const initialDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    fireEvent.change(within(initialDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '19' },
    })
    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(initialDrawer).findByRole('alert')

    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    expect(await screen.findByText(/you have no bookings yet\./i)).toBeTruthy()
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    await returnToExploreEvents('Hyderabad Midnight Music Festival')
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    const reopenedDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    const restoredInput = within(reopenedDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement
    expect(restoredInput.value).toBe('19')
    expect(within(reopenedDrawer).getByText(/19\s*×\s*₹?1,499\.00/)).toBeTruthy()

    const stickyFooter = reopenedDrawer.querySelector<HTMLElement>(
      '[data-testid="booking-drawer-footer"]',
    )
    expect(stickyFooter).not.toBeNull()
    if (!stickyFooter) {
      throw new Error('Expected booking drawer sticky footer')
    }
    expect(within(stickyFooter).getByText(/₹?28,481\.00/)).toBeTruthy()

    fireEvent.click(within(stickyFooter).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, retryCall] = findBookCalls(fetchMock, 42)
    expect(JSON.parse(String(retryCall[1]?.body))).toEqual({
      tickets: 19,
      expected_ticket_price: '1499.00',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })

    const originalKey = expectValidIdempotencyKey(firstCall)
    const retryKey = expectValidIdempotencyKey(retryCall)
    expect(retryKey).toBe(originalKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b901\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('9. HTTP 503 restores pending quantity 19, price breakdown, total INR 28,481.00, and reuses Idempotency-Key across My Bookings navigation', async () => {
  const initialEvents = makeMultiTicketEvents()
  const fetchMock = mockNavigationIdempotencyFetch({
    initialEvents,
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Booking service temporarily unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 902 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const initialDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    fireEvent.change(within(initialDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '19' },
    })
    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(initialDrawer).findByRole('alert')

    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    expect(await screen.findByText(/you have no bookings yet\./i)).toBeTruthy()
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    await returnToExploreEvents('Hyderabad Midnight Music Festival')
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    const reopenedDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    const restoredInput = within(reopenedDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement
    expect(restoredInput.value).toBe('19')
    expect(within(reopenedDrawer).getByText(/19\s*×\s*₹?1,499\.00/)).toBeTruthy()

    const stickyFooter = reopenedDrawer.querySelector<HTMLElement>(
      '[data-testid="booking-drawer-footer"]',
    )
    expect(stickyFooter).not.toBeNull()
    if (!stickyFooter) {
      throw new Error('Expected booking drawer sticky footer')
    }
    expect(within(stickyFooter).getByText(/₹?28,481\.00/)).toBeTruthy()

    fireEvent.click(within(stickyFooter).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstCall, retryCall] = findBookCalls(fetchMock, 42)
    expect(JSON.parse(String(retryCall[1]?.body))).toEqual({
      tickets: 19,
      expected_ticket_price: '1499.00',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })

    const originalKey = expectValidIdempotencyKey(firstCall)
    const retryKey = expectValidIdempotencyKey(retryCall)
    expect(retryKey).toBe(originalKey)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b902\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('10. completed booking clears pending quantity and starts the next purchase at 1 with a fresh key', async () => {
  const initialEvents = makeMultiTicketEvents()
  const fetchMock = mockNavigationIdempotencyFetch({
    initialEvents,
    onBook: ({ callIndex, addBooking }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Temporary gateway outage' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const bookingId = callIndex === 2 ? 903 : 904
      addBooking({
        id: bookingId,
        event_id: 42,
        tickets: callIndex === 2 ? 19 : 1,
        total_price: callIndex === 2 ? '28481.00' : '1499.00',
        booked_at: '2026-12-12T10:00:00+00:00',
        status: 'confirmed',
      })
      return new Response(JSON.stringify({ id: bookingId }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const firstDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    fireEvent.change(within(firstDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '19' },
    })
    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(firstDrawer).findByRole('alert')

    fireEvent.click(within(firstDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    await returnToExploreEvents('Hyderabad Midnight Music Festival')

    const retryDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    expect((within(retryDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('19')
    fireEvent.click(within(retryDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect((await screen.findByRole('status')).textContent).toMatch(/\b903\b/)

    await navigateToMyBookings()
    expect(await screen.findByText(/#903/)).toBeTruthy()
    await returnToExploreEvents('Hyderabad Midnight Music Festival')

    const nextPurchaseDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    expect(findBookCalls(fetchMock)).toHaveLength(2)
    expect(
      (within(nextPurchaseDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value,
    ).toBe('1')
    expect(within(nextPurchaseDrawer).getByText(/1\s*×\s*₹?1,499\.00/)).toBeTruthy()

    fireEvent.click(within(nextPurchaseDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(3)
    })

    const [, completedRetryCall, nextPurchaseCall] = findBookCalls(fetchMock, 42)
    const completedKey = expectValidIdempotencyKey(completedRetryCall)
    const freshKey = expectValidIdempotencyKey(nextPurchaseCall)
    expect(freshKey).not.toBe(completedKey)
    expect(JSON.parse(String(nextPurchaseCall[1]?.body))).toEqual({
      tickets: 1,
      expected_ticket_price: '1499.00',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })
  } finally {
    fetchMock.mockRestore()
  }
})

test('11. signing out and switching accounts clears pending ticket quantity 19 and purchase identity', async () => {
  const aliceEmail = 'alice@example.com'
  const bobEmail = 'bob@example.com'
  const aliceToken = 'fictional-qty-alice-token'
  const bobToken = 'fictional-qty-bob-token'

  const initialEvents = makeMultiTicketEvents()
  const fetchMock = mockNavigationIdempotencyFetch({
    initialEvents,
    accounts: {
      [aliceEmail]: aliceToken,
      [bobEmail]: bobToken,
    },
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(JSON.stringify({ id: 905 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer(aliceEmail, 'alice-secret-passphrase')

    const aliceDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    fireEvent.change(within(aliceDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '19' },
    })
    fireEvent.click(within(aliceDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(aliceDrawer).findByRole('alert')

    fireEvent.click(within(aliceDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    await returnToExploreEvents('Hyderabad Midnight Music Festival')

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))
    await screen.findByRole('heading', { name: /sign in to your account/i })

    await signInCustomer(bobEmail, 'bob-secret-passphrase')

    const bobDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    expect((within(bobDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('1')
    expect(within(bobDrawer).queryByText(/28,481\.00/)).toBeNull()

    fireEvent.click(within(bobDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [aliceCall, bobCall] = findBookCalls(fetchMock, 42)
    expect(JSON.parse(String(bobCall[1]?.body))).toEqual({
      tickets: 1,
      expected_ticket_price: '1499.00',
      expected_venue: initialEvents[0].venue,
      expected_starts_at: initialEvents[0].starts_at,
    })
    const aliceKey = expectValidIdempotencyKey(aliceCall)
    const bobKey = expectValidIdempotencyKey(bobCall)
    expect(bobKey).not.toBe(aliceKey)
  } finally {
    fetchMock.mockRestore()
  }
})

test('12. a different event does not inherit pending ticket quantity 19 across navigation', async () => {
  const fetchMock = mockNavigationIdempotencyFetch({
    initialEvents: makeMultiTicketEvents(),
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Booking service busy' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 906 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    render(<App />)
    await signInCustomer()

    const musicDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    fireEvent.change(within(musicDrawer).getByLabelText(/^tickets$/i), {
      target: { value: '19' },
    })
    fireEvent.click(within(musicDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    })
    await within(musicDrawer).findByRole('alert')

    fireEvent.click(within(musicDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await navigateToMyBookings()
    await returnToExploreEvents('Tech Meetup')
    expect(findBookCalls(fetchMock)).toHaveLength(1)

    const techDrawer = await openBookingDrawerForEvent('Tech Meetup')
    expect((within(techDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('1')
    expect(within(techDrawer).getByText(/1\s*×\s*₹?150\.00/)).toBeTruthy()
    fireEvent.click(within(techDrawer).getByRole('button', { name: /^cancel$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    const reopenedMusicDrawer = await openBookingDrawerForEvent('Hyderabad Midnight Music Festival')
    expect(findBookCalls(fetchMock)).toHaveLength(1)
    expect(
      (within(reopenedMusicDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value,
    ).toBe('19')
    expect(within(reopenedMusicDrawer).getByText(/₹?28,481\.00/)).toBeTruthy()

    fireEvent.click(within(reopenedMusicDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findBookCalls(fetchMock, 42)).toHaveLength(2)
    })

    const [firstMusicCall, retryMusicCall] = findBookCalls(fetchMock, 42)
    expect(retryMusicCall[1]?.body).toBe(firstMusicCall[1]?.body)
    const firstKey = expectValidIdempotencyKey(firstMusicCall)
    const retryKey = expectValidIdempotencyKey(retryMusicCall)
    expect(retryKey).toBe(firstKey)
  } finally {
    fetchMock.mockRestore()
  }
})

