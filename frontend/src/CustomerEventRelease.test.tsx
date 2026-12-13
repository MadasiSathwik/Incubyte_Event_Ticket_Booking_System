import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { formatLocalDateTime } from './formatting'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.style.overflow = ''
})

type FetchCall = Parameters<typeof fetch>

interface MockCustomerEvent {
  id: number
  event_code: string
  name: string
  venue: string
  category: string
  starts_at: string
  ticket_price: string
  seats_available: number
  booking_opens_at?: string | null
  release_status?: 'scheduled' | 'released'
}

const FIXED_NOW = new Date('2027-05-01T12:00:00.000Z')

function isoAfterMs(ms: number, base: Date = FIXED_NOW): string {
  return new Date(base.getTime() + ms).toISOString()
}

function makeReleaseEvent(overrides: Partial<MockCustomerEvent> = {}): MockCustomerEvent {
  return {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: isoAfterMs(7 * 24 * 60 * 60 * 1000),
    ticket_price: '249.50',
    seats_available: 20,
    booking_opens_at: null,
    release_status: 'released',
    ...overrides,
  }
}

function parseRequestUrl(input: RequestInfo | URL): URL {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.pathname + input.search
        : input.url
  return new URL(raw, 'http://localhost')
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

function mockCustomerReleaseFetch(options?: {
  accessToken?: string
  email?: string
  initialEvents?: MockCustomerEvent[]
  onEventsGet?: (context: {
    callIndex: number
    url: URL
    events: MockCustomerEvent[]
    setEvents: (nextEvents: MockCustomerEvent[]) => void
  }) => Promise<Response> | Response
  onBook?: (context: {
    callIndex: number
    eventId: number
    body: Record<string, unknown>
    headers: Headers
    events: MockCustomerEvent[]
    setEvents: (nextEvents: MockCustomerEvent[]) => void
  }) => Promise<Response> | Response
}) {
  const accessToken = options?.accessToken ?? 'fictional-customer-release-token'
  const email = options?.email ?? 'attendee@example.com'
  let events = (options?.initialEvents ?? [makeReleaseEvent()]).map((item) => ({ ...item }))
  let eventsGetCount = 0
  let bookCount = 0

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = parseRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()

    if (url.pathname === '/api/auth/login' && method === 'POST') {
      return new Response(JSON.stringify({ access_token: accessToken, token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (url.pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (url.pathname === '/api/auth/logout' && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    if (url.pathname === '/api/bookings/me' && method === 'GET') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if ((url.pathname === '/api/events' || url.pathname === '/api/events/search') && method === 'GET') {
      eventsGetCount += 1
      if (options?.onEventsGet) {
        return options.onEventsGet({
          callIndex: eventsGetCount,
          url,
          events,
          setEvents: (nextEvents) => {
            events = nextEvents
          },
        })
      }

      const includeRelease = url.searchParams.get('include_release') === 'true'
      let filtered = events
      if (url.pathname === '/api/events/search') {
        const nameFilter = (url.searchParams.get('name') ?? '').trim().toLowerCase()
        const venueFilter = (url.searchParams.get('venue') ?? '').trim().toLowerCase()
        const categoryFilter = (url.searchParams.get('category') ?? '').trim().toLowerCase()
        const minPriceRaw = url.searchParams.get('min_price')
        const maxPriceRaw = url.searchParams.get('max_price')
        filtered = events.filter((event) => {
          if (nameFilter && !event.name.toLowerCase().includes(nameFilter)) {
            return false
          }
          if (venueFilter && !event.venue.toLowerCase().includes(venueFilter)) {
            return false
          }
          if (categoryFilter && event.category.toLowerCase() !== categoryFilter) {
            return false
          }
          if (minPriceRaw !== null && Number(event.ticket_price) < Number(minPriceRaw)) {
            return false
          }
          if (maxPriceRaw !== null && Number(event.ticket_price) > Number(maxPriceRaw)) {
            return false
          }
          return true
        })
      }

      const serialized = filtered.map((event) => {
        if (includeRelease) {
          return event
        }
        const { booking_opens_at: _opensAt, release_status: _status, ...publicFields } = event
        return publicFields
      })
      return new Response(JSON.stringify(serialized), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const bookMatch = /^\/api\/events\/(\d+)\/book$/.exec(url.pathname)
    if (bookMatch && method === 'POST') {
      bookCount += 1
      const eventId = Number(bookMatch[1])
      const parsedBody =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}
      const headers = getCallHeaders([input, init])

      if (options?.onBook) {
        return options.onBook({
          callIndex: bookCount,
          eventId,
          body: parsedBody,
          headers,
          events,
          setEvents: (nextEvents) => {
            events = nextEvents
          },
        })
      }

      const targetEvent = events.find((item) => item.id === eventId)
      if (targetEvent?.release_status === 'scheduled') {
        return new Response(JSON.stringify({ detail: 'Ticket sales have not opened yet' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const bookingId = 900 + bookCount
      const bookedTickets = typeof parsedBody.tickets === 'number' ? parsedBody.tickets : 1
      events = events.map((item) =>
        item.id === eventId
          ? { ...item, seats_available: Math.max(0, item.seats_available - bookedTickets) }
          : item,
      )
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

function findEventGetCalls(fetchMock: ReturnType<typeof mockCustomerReleaseFetch>): FetchCall[] {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const { pathname } = parseRequestUrl(input)
    return method === 'GET' && (pathname === '/api/events' || pathname === '/api/events/search')
  })
}

function findBookCalls(
  fetchMock: ReturnType<typeof mockCustomerReleaseFetch>,
  eventId?: number,
): FetchCall[] {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const { pathname } = parseRequestUrl(input)
    if (method !== 'POST') {
      return false
    }
    return eventId !== undefined
      ? pathname === `/api/events/${eventId}/book`
      : /^\/api\/events\/\d+\/book$/.test(pathname)
  })
}

async function advanceFakeTime(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function flushFakeRenderCycles(cycles = 3) {
  for (let i = 0; i < cycles; i += 1) {
    await advanceFakeTime(0)
  }
}

async function renderAndSignInWithFakeClock(
  fetchMock: ReturnType<typeof mockCustomerReleaseFetch>,
  email = 'attendee@example.com',
) {
  void fetchMock
  render(<App />)
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: 'correct-horse-battery-staple' },
  })
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }))
  await flushFakeRenderCycles(4)
  expect(screen.getByRole('heading', { name: /^upcoming events$/i })).toBeTruthy()
}

function findEventContainer(eventName: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: eventName })
  const container = heading.closest<HTMLElement>('article, li')
  expect(container).not.toBeNull()
  if (!container) {
    throw new Error(`Expected ${eventName} inside an article or list item`)
  }
  return container
}

function createDeferred<T>() {
  let resolvePromise: (value: T) => void = () => {}
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve
  })
  return { promise, resolve: resolvePromise }
}

test('1. customer event discovery requests GET /api/events with include_release=true', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const accessToken = 'fictional-discovery-release-token'
  const fetchMock = mockCustomerReleaseFetch({ accessToken })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const getCalls = findEventGetCalls(fetchMock)
    expect(getCalls).toHaveLength(1)
    const call = getCalls[0]
    const url = parseRequestUrl(call[0])
    expect(url.pathname).toBe('/api/events')
    expect(url.searchParams.get('include_release')).toBe('true')
    expect(getCallHeaders(call).get('authorization')).toBe(`Bearer ${accessToken}`)
  } finally {
    fetchMock.mockRestore()
  }
})

test('2. customer event search preserves all filter parameters and includes include_release=true', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({ id: 42, name: 'Hyderabad Jazz Night', venue: 'City Hall', category: 'concert', ticket_price: '180.00' }),
      makeReleaseEvent({ id: 88, name: 'Tech Meetup', venue: 'Hub', category: 'tech', ticket_price: '50.00' }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    fireEvent.click(screen.getByRole('button', { name: /^filters/i }))
    fireEvent.change(screen.getByLabelText(/^event name$/i), { target: { value: 'jazz' } })
    fireEvent.change(screen.getByLabelText(/^venue$/i), { target: { value: 'City Hall' } })
    fireEvent.change(screen.getByLabelText(/^category$/i), { target: { value: 'concert' } })
    fireEvent.change(screen.getByLabelText(/^from date$/i), { target: { value: '2027-05-05' } })
    fireEvent.change(screen.getByLabelText(/^to date$/i), { target: { value: '2027-05-20' } })
    fireEvent.change(screen.getByLabelText(/^minimum price$/i), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText(/^maximum price$/i), { target: { value: '250' } })
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    await flushFakeRenderCycles(3)

    const searchCalls = findEventGetCalls(fetchMock).filter(
      ([input]) => parseRequestUrl(input).pathname === '/api/events/search',
    )
    expect(searchCalls).toHaveLength(1)
    const searchUrl = parseRequestUrl(searchCalls[0][0])
    expect(searchUrl.searchParams.get('name')).toBe('jazz')
    expect(searchUrl.searchParams.get('venue')).toBe('City Hall')
    expect(searchUrl.searchParams.get('category')).toBe('concert')
    expect(searchUrl.searchParams.get('date_from')).toBe('2027-05-05')
    expect(searchUrl.searchParams.get('date_to')).toBe('2027-05-20')
    expect(searchUrl.searchParams.get('min_price')).toBe('100')
    expect(searchUrl.searchParams.get('max_price')).toBe('250')
    expect(searchUrl.searchParams.get('include_release')).toBe('true')
  } finally {
    fetchMock.mockRestore()
  }
})

test('3. scheduled featured event remains visible with Coming Soon, release date, countdown, and blocked booking', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(2 * 60 * 60 * 1000 + 5 * 60 * 1000 + 30 * 1000)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Deccan Midnight Gala',
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
        seats_available: 40,
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const hero = findEventContainer('Deccan Midnight Gala')
    expect(within(hero).getAllByText(/coming soon/i).length).toBeGreaterThanOrEqual(1)
    expect(hero.textContent).toContain(formatLocalDateTime(releaseIso))
    expect(hero.textContent).toMatch(/0?2\s*(?:h|:)\s*0?5\s*(?:m|:)\s*30/i)

    expect(within(hero).queryByRole('button', { name: /^book now$/i })).toBeNull()
    const comingSoonButton = within(hero).queryByRole('button', { name: /coming soon|not.*open/i })
    if (comingSoonButton) {
      expect((comingSoonButton as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(comingSoonButton)
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(findBookCalls(fetchMock)).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('4. scheduled discovery cards display release status, release date, and disabled booking', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const cardReleaseIso = isoAfterMs(26 * 60 * 60 * 1000 + 15 * 60 * 1000)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Open Featured Show',
        release_status: 'released',
        booking_opens_at: null,
        seats_available: 25,
      }),
      makeReleaseEvent({
        id: 88,
        name: 'Upcoming Arena Drop',
        starts_at: isoAfterMs(10 * 24 * 60 * 60 * 1000),
        booking_opens_at: cardReleaseIso,
        release_status: 'scheduled',
        seats_available: 18,
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const card = findEventContainer('Upcoming Arena Drop')
    expect(card.textContent).toMatch(/coming soon/i)
    expect(card.textContent).toContain(formatLocalDateTime(cardReleaseIso))
    expect(within(card).queryByRole('button', { name: /^book now$/i })).toBeNull()
    const cardButton = within(card).queryByRole('button', { name: /coming soon|not.*open/i })
    if (cardButton) {
      expect((cardButton as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(cardButton)
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(findBookCalls(fetchMock, 88)).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('5. released events keep Book Now flow and zero-seat events show Sold Out without booking', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Available Night',
        seats_available: 15,
        booking_opens_at: null,
        release_status: 'released',
      }),
      makeReleaseEvent({
        id: 88,
        name: 'Sold Out Show',
        seats_available: 0,
        booking_opens_at: null,
        release_status: 'released',
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const soldOutCard = findEventContainer('Sold Out Show')
    const soldOutButton = within(soldOutCard).getByRole('button', { name: /^sold out$/i }) as HTMLButtonElement
    expect(soldOutButton.disabled).toBe(true)
    expect(within(soldOutCard).getAllByText(/^sold out$/i).length).toBeGreaterThanOrEqual(1)
    fireEvent.click(soldOutButton)
    expect(screen.queryByRole('dialog')).toBeNull()

    const availableHero = findEventContainer('Available Night')
    const bookNowButton = within(availableHero).getByRole('button', { name: /^book now$/i }) as HTMLButtonElement
    expect(bookNowButton.disabled).toBe(false)
    fireEvent.click(bookNowButton)

    const drawer = screen.getByRole('dialog')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await flushFakeRenderCycles(3)
    expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    expect(screen.getByRole('status').textContent).toMatch(/\b901\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('6. released events with 1 to 10 seats display an honest limited-availability indicator without fabricated metrics', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Intimate Hero Acoustic',
        seats_available: 4,
        release_status: 'released',
        booking_opens_at: null,
      }),
      makeReleaseEvent({
        id: 88,
        name: 'Last Ten Lounge',
        seats_available: 10,
        release_status: 'released',
        booking_opens_at: null,
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const hero = findEventContainer('Intimate Hero Acoustic')
    expect(within(hero).getByText(/\b4\s+seats?\b/i)).toBeTruthy()
    expect(hero.textContent).toMatch(/limited|only\s+4\s+seats?/i)

    const card = findEventContainer('Last Ten Lounge')
    expect(within(card).getByText(/\b10\s+seats?\b/i)).toBeTruthy()
    expect(card.textContent).toMatch(/limited|only\s+10\s+seats?/i)
  } finally {
    fetchMock.mockRestore()
  }
})

test('7. released events with more than 10 seats do not display misleading scarcity indicators', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Spacious Hall Concert',
        seats_available: 11,
        release_status: 'released',
        booking_opens_at: null,
      }),
      makeReleaseEvent({
        id: 88,
        name: 'Stadium Open Lawn',
        seats_available: 120,
        release_status: 'released',
        booking_opens_at: null,
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const hero = findEventContainer('Spacious Hall Concert')
    expect(within(hero).getByText(/\b11\s+seats?\b/i)).toBeTruthy()
    expect(hero.textContent).not.toMatch(/limited|almost sold out|selling fast|hurry/i)

    const card = findEventContainer('Stadium Open Lawn')
    expect(within(card).getByText(/\b120\s+seats?\b/i)).toBeTruthy()
    expect(card.textContent).not.toMatch(/limited|almost sold out|selling fast|hurry/i)
  } finally {
    fetchMock.mockRestore()
  }
})

test('8. free events communicate free admission while preserving expected_ticket_price "0.00" during booking', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const freeParkEvent = makeReleaseEvent({
    id: 42,
    name: 'Community Symphony in the Park',
    ticket_price: '0.00',
    seats_available: 50,
    release_status: 'released',
    booking_opens_at: null,
  })
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [freeParkEvent],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const hero = findEventContainer('Community Symphony in the Park')
    expect(within(hero).getByText(/\bfree(?:\s+admission)?\b/i)).toBeTruthy()

    fireEvent.click(within(hero).getByRole('button', { name: /^book now$/i }))
    const drawer = screen.getByRole('dialog')
    fireEvent.change(within(drawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await flushFakeRenderCycles(3)

    const bookCalls = findBookCalls(fetchMock, 42)
    expect(bookCalls).toHaveLength(1)
    expect(JSON.parse(String(bookCalls[0][1]?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '0.00',
      expected_venue: freeParkEvent.venue,
      expected_starts_at: freeParkEvent.starts_at,
    })
  } finally {
    fetchMock.mockRestore()
  }
})

test('9. countdown updates automatically as time advances without manual refresh requests', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(2 * 60 * 1000 + 5 * 1000)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Timed Festival Release',
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    const initialCalls = findEventGetCalls(fetchMock).length

    const hero = findEventContainer('Timed Festival Release')
    expect(hero.textContent).toMatch(/0?2\s*(?:m|:)\s*0?5/i)

    await advanceFakeTime(10_000)
    expect(findEventContainer('Timed Festival Release').textContent).toMatch(/0?1\s*(?:m|:)\s*55/i)
    expect(findEventGetCalls(fetchMock)).toHaveLength(initialCalls)

    await advanceFakeTime(60_000)
    expect(findEventContainer('Timed Festival Release').textContent).toMatch(/\b55\s*s?\b/i)
    expect(findEventContainer('Timed Festival Release').textContent).not.toMatch(/0?1\s*(?:m|:)\s*55/i)
    expect(findEventGetCalls(fetchMock)).toHaveLength(initialCalls)
  } finally {
    fetchMock.mockRestore()
  }
})

test('10. reaching booking_opens_at triggers an automatic refresh request', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(30_000)
  const accessToken = 'fictional-auto-refresh-token'
  const fetchMock = mockCustomerReleaseFetch({
    accessToken,
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Auto Refresh Show',
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    expect(findEventGetCalls(fetchMock)).toHaveLength(1)

    await advanceFakeTime(29_000)
    expect(findEventGetCalls(fetchMock)).toHaveLength(1)

    await advanceFakeTime(1_000)
    await flushFakeRenderCycles(2)

    const getCalls = findEventGetCalls(fetchMock)
    expect(getCalls).toHaveLength(2)
    expect(parseRequestUrl(getCalls[1][0]).searchParams.get('include_release')).toBe('true')
    expect(getCallHeaders(getCalls[1]).get('authorization')).toBe(`Bearer ${accessToken}`)
  } finally {
    fetchMock.mockRestore()
  }
})

test('11. booking remains unavailable until server confirms release_status="released"', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(20_000)
  const deferredRefresh = createDeferred<Response>()

  const scheduledEvent = makeReleaseEvent({
    id: 42,
    name: 'Pending Server Gate',
    booking_opens_at: releaseIso,
    release_status: 'scheduled',
    seats_available: 15,
  })

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [scheduledEvent],
    onEventsGet: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify([scheduledEvent]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return deferredRefresh.promise
    },
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    await advanceFakeTime(25_000)
    await flushFakeRenderCycles(2)

    expect(findEventGetCalls(fetchMock).length).toBeGreaterThanOrEqual(2)
    const hero = findEventContainer('Pending Server Gate')
    expect(within(hero).queryByRole('button', { name: /^book now$/i })).toBeNull()
    expect(findBookCalls(fetchMock)).toHaveLength(0)

    deferredRefresh.resolve(
      new Response(JSON.stringify([scheduledEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await flushFakeRenderCycles(2)
    expect(within(findEventContainer('Pending Server Gate')).queryByRole('button', { name: /^book now$/i })).toBeNull()
  } finally {
    deferredRefresh.resolve(
      new Response(JSON.stringify([scheduledEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fetchMock.mockRestore()
  }
})

test('12. released server response automatically enables booking without page navigation or reload', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(20_000)
  const scheduledEvent = makeReleaseEvent({
    id: 42,
    name: 'Live Unlock Concert',
    booking_opens_at: releaseIso,
    release_status: 'scheduled',
    seats_available: 12,
  })

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [scheduledEvent],
    onEventsGet: ({ callIndex, events: currentEvents, setEvents }) => {
      const nextEvents =
        callIndex === 1
          ? currentEvents
          : currentEvents.map((item) => ({
              ...item,
              release_status: 'released' as const,
            }))
      setEvents(nextEvents)
      return new Response(JSON.stringify(nextEvents), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    const initialHero = findEventContainer('Live Unlock Concert')
    expect(within(initialHero).getAllByText(/coming soon/i).length).toBeGreaterThanOrEqual(1)
    expect(initialHero.textContent).toContain(formatLocalDateTime(releaseIso))
    expect(within(initialHero).queryByRole('button', { name: /^book now$/i })).toBeNull()
    const prematureButton = within(initialHero).queryByRole('button', { name: /coming soon|not.*open/i })
    if (prematureButton) {
      expect((prematureButton as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(prematureButton)
    }
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(findBookCalls(fetchMock)).toHaveLength(0)

    await advanceFakeTime(19_000)
    expect(findEventGetCalls(fetchMock)).toHaveLength(1)
    expect(within(findEventContainer('Live Unlock Concert')).queryByRole('button', { name: /^book now$/i })).toBeNull()

    await advanceFakeTime(1_000)
    await flushFakeRenderCycles(3)

    const refreshCalls = findEventGetCalls(fetchMock)
    expect(refreshCalls.length).toBeGreaterThanOrEqual(2)
    expect(parseRequestUrl(refreshCalls[1][0]).searchParams.get('include_release')).toBe('true')

    const hero = findEventContainer('Live Unlock Concert')
    expect(hero.textContent).not.toMatch(/coming soon/i)
    const bookNowButton = within(hero).getByRole('button', { name: /^book now$/i }) as HTMLButtonElement
    expect(bookNowButton.disabled).toBe(false)

    fireEvent.click(bookNowButton)
    const drawer = screen.getByRole('dialog')
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(3)

    const bookCalls = findBookCalls(fetchMock, 42)
    expect(bookCalls).toHaveLength(1)
    expect(JSON.parse(String(bookCalls[0][1]?.body))).toEqual({
      tickets: 1,
      expected_ticket_price: '249.50',
      expected_venue: scheduledEvent.venue,
      expected_starts_at: scheduledEvent.starts_at,
    })
    expect(getCallHeaders(bookCalls[0]).get('idempotency-key')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    const confirmation = screen.getByRole('status')
    expect(confirmation.textContent).toMatch(/Live Unlock Concert/)
    expect(confirmation.textContent).toMatch(/\b901\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('13. persistent scheduled response after countdown zero keeps booking disabled with bounded backoff', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(15_000)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Delayed Server Unlock',
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    expect(findEventGetCalls(fetchMock)).toHaveLength(1)

    await advanceFakeTime(15_000)
    await flushFakeRenderCycles(2)
    expect(findEventGetCalls(fetchMock).length).toBeGreaterThanOrEqual(2)

    await advanceFakeTime(5_000)
    const callsAfterFiveSeconds = findEventGetCalls(fetchMock).length
    expect(callsAfterFiveSeconds).toBeLessThanOrEqual(4)

    for (let step = 0; step < 10; step += 1) {
      await advanceFakeTime(60_000)
    }
    const callsAfterTenMinutes = findEventGetCalls(fetchMock).length
    expect(callsAfterTenMinutes).toBeLessThanOrEqual(8)

    expect(within(findEventContainer('Delayed Server Unlock')).queryByRole('button', { name: /^book now$/i })).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

test('14. automatic release refresh preserves active search, venue, category, date, and price filters', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(30_000)
  const jazzEvent = makeReleaseEvent({
    id: 42,
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'concert',
    ticket_price: '180.00',
    booking_opens_at: releaseIso,
    release_status: 'scheduled',
  })
  const ignoredEvent = makeReleaseEvent({
    id: 88,
    name: 'Tech Meetup',
    venue: 'Innovation Hub',
    category: 'tech',
    ticket_price: '50.00',
    booking_opens_at: null,
    release_status: 'released',
  })

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [jazzEvent, ignoredEvent],
    onEventsGet: ({ url, callIndex }) => {
      if (url.pathname === '/api/events/search') {
        const result =
          callIndex >= 3
            ? [{ ...jazzEvent, release_status: 'released' as const }]
            : [jazzEvent]
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify([jazzEvent, ignoredEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    fireEvent.click(screen.getByRole('button', { name: /^filters/i }))
    fireEvent.change(screen.getByLabelText(/^event name$/i), { target: { value: 'jazz' } })
    fireEvent.change(screen.getByLabelText(/^venue$/i), { target: { value: 'City Hall' } })
    fireEvent.change(screen.getByLabelText(/^category$/i), { target: { value: 'concert' } })
    fireEvent.change(screen.getByLabelText(/^from date$/i), { target: { value: '2027-05-05' } })
    fireEvent.change(screen.getByLabelText(/^to date$/i), { target: { value: '2027-05-20' } })
    fireEvent.change(screen.getByLabelText(/^minimum price$/i), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText(/^maximum price$/i), { target: { value: '250' } })
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    await flushFakeRenderCycles(3)
    expect(screen.queryByText('Tech Meetup')).toBeNull()

    await advanceFakeTime(30_000)
    await flushFakeRenderCycles(3)

    const getCalls = findEventGetCalls(fetchMock)
    const autoCall = getCalls[getCalls.length - 1]
    const autoUrl = parseRequestUrl(autoCall[0])
    expect(autoUrl.pathname).toBe('/api/events/search')
    expect(autoUrl.searchParams.get('name')).toBe('jazz')
    expect(autoUrl.searchParams.get('venue')).toBe('City Hall')
    expect(autoUrl.searchParams.get('category')).toBe('concert')
    expect(autoUrl.searchParams.get('date_from')).toBe('2027-05-05')
    expect(autoUrl.searchParams.get('date_to')).toBe('2027-05-20')
    expect(autoUrl.searchParams.get('min_price')).toBe('100')
    expect(autoUrl.searchParams.get('max_price')).toBe('250')
    expect(autoUrl.searchParams.get('include_release')).toBe('true')

    expect(screen.queryByText('Tech Meetup')).toBeNull()
    expect(within(findEventContainer('Hyderabad Jazz Night')).getByRole('button', { name: /^book now$/i })).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('15. multiple scheduled events sharing a release time coalesce into a single refresh request', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const sharedReleaseIso = isoAfterMs(25_000)
  const sharedEvents = [
    makeReleaseEvent({ id: 42, name: 'Stage Alpha', booking_opens_at: sharedReleaseIso, release_status: 'scheduled' }),
    makeReleaseEvent({ id: 43, name: 'Stage Beta', booking_opens_at: sharedReleaseIso, release_status: 'scheduled' }),
    makeReleaseEvent({ id: 44, name: 'Stage Gamma', booking_opens_at: sharedReleaseIso, release_status: 'scheduled' }),
  ]

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: sharedEvents,
    onEventsGet: ({ callIndex }) => {
      const payload =
        callIndex === 1
          ? sharedEvents
          : sharedEvents.map((event) => ({ ...event, release_status: 'released' as const }))
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    expect(findEventGetCalls(fetchMock)).toHaveLength(1)

    await advanceFakeTime(25_000)
    await flushFakeRenderCycles(3)

    expect(findEventGetCalls(fetchMock)).toHaveLength(2)
  } finally {
    fetchMock.mockRestore()
  }
})

test('16. returning to an active browser tab rechecks relevant scheduled release availability', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(30_000)
  const scheduledEvent = makeReleaseEvent({
    id: 42,
    name: 'Resume Tab Concert',
    booking_opens_at: releaseIso,
    release_status: 'scheduled',
  })

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [scheduledEvent],
    onEventsGet: ({ callIndex }) => {
      const payload =
        callIndex === 1
          ? [scheduledEvent]
          : [{ ...scheduledEvent, release_status: 'released' as const }]
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  const originalDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState')

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    const callsBeforeHide = findEventGetCalls(fetchMock).length

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    vi.setSystemTime(new Date(FIXED_NOW.getTime() + 45_000))

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })
    await flushFakeRenderCycles(3)

    expect(findEventGetCalls(fetchMock).length).toBeGreaterThan(callsBeforeHide)
    expect(
      within(findEventContainer('Resume Tab Concert')).getByRole('button', { name: /^book now$/i }),
    ).toBeTruthy()
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(document, 'visibilityState', originalDescriptor)
    } else {
      Reflect.deleteProperty(document, 'visibilityState')
    }
    fetchMock.mockRestore()
  }
})

test('17. navigating away or signing out cleans up release timers and ignores delayed refreshes', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(20_000)
  const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout')
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Timer Cleanup Concert',
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    const callsWhileActive = findEventGetCalls(fetchMock).length
    expect(within(findEventContainer('Timer Cleanup Concert')).queryByRole('button', { name: /^book now$/i })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await flushFakeRenderCycles(2)
    expect(screen.getByRole('heading', { name: /^my bookings$/i })).toBeTruthy()

    await advanceFakeTime(60_000)
    expect(findEventGetCalls(fetchMock)).toHaveLength(callsWhileActive)

    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^explore events$/i }))
    await flushFakeRenderCycles(3)
    const callsBeforeSignOut = findEventGetCalls(fetchMock).length

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))
    await flushFakeRenderCycles(3)
    expect(screen.getByRole('heading', { name: /sign in to your account/i })).toBeTruthy()

    await advanceFakeTime(60_000)
    expect(findEventGetCalls(fetchMock)).toHaveLength(callsBeforeSignOut)
    expect(clearTimeoutSpy).toHaveBeenCalled()
  } finally {
    fetchMock.mockRestore()
  }
})

test('18. server HTTP 409 "Ticket sales have not opened yet" shows alert, refreshes availability, and avoids price dialog or auto-retry', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(10 * 60 * 1000)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Clock Skew Show',
        booking_opens_at: releaseIso,
        release_status: 'released',
        seats_available: 15,
      }),
    ],
    onEventsGet: ({ callIndex }) => {
      const status = callIndex === 1 ? ('released' as const) : ('scheduled' as const)
      return new Response(
        JSON.stringify([
          makeReleaseEvent({
            id: 42,
            name: 'Clock Skew Show',
            booking_opens_at: releaseIso,
            release_status: status,
            seats_available: 15,
          }),
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    },
    onBook: () =>
      new Response(JSON.stringify({ detail: 'Ticket sales have not opened yet' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      }),
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    fireEvent.click(within(findEventContainer('Clock Skew Show')).getByRole('button', { name: /^book now$/i }))
    const drawer = screen.getByRole('dialog')
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))

    await flushFakeRenderCycles(4)

    expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    expect(findEventGetCalls(fetchMock).length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/ticket sales have not opened yet/i)
    expect(within(findEventContainer('Clock Skew Show')).queryByRole('button', { name: /^book now$/i })).toBeNull()
    expect(within(findEventContainer('Clock Skew Show')).getByText(/coming soon/i)).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('19. idempotency, quantity restoration across navigation, and price-change confirmation remain compatible after scheduled release', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(5_000)
  let currentPrice = '249.50'
  let isReleased = false

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'Release Compatibility Show',
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
        ticket_price: '249.50',
        seats_available: 20,
      }),
    ],
    onEventsGet: () =>
      new Response(
        JSON.stringify([
          makeReleaseEvent({
            id: 42,
            name: 'Release Compatibility Show',
            booking_opens_at: releaseIso,
            release_status: isReleased ? 'released' : 'scheduled',
            ticket_price: currentPrice,
            seats_available: 20,
          }),
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    onBook: ({ callIndex, body }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Temporary gateway failure' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (body.expected_ticket_price === '249.50') {
        currentPrice = '399.00'
        return new Response(JSON.stringify({ detail: 'Ticket price has changed' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 950 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    expect(within(findEventContainer('Release Compatibility Show')).queryByRole('button', { name: /^book now$/i })).toBeNull()

    isReleased = true
    await advanceFakeTime(5_000)
    await flushFakeRenderCycles(3)

    fireEvent.click(within(findEventContainer('Release Compatibility Show')).getByRole('button', { name: /^book now$/i }))
    const initialDrawer = screen.getByRole('dialog')
    fireEvent.change(within(initialDrawer).getByLabelText(/^tickets$/i), { target: { value: '4' } })
    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(3)
    expect(within(initialDrawer).getByRole('alert')).toBeTruthy()

    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^cancel$/i }))
    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await flushFakeRenderCycles(2)
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^explore events$/i }))
    await flushFakeRenderCycles(3)

    fireEvent.click(within(findEventContainer('Release Compatibility Show')).getByRole('button', { name: /^book now$/i }))
    const restoredDrawer = screen.getByRole('dialog')
    expect((within(restoredDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('4')
    fireEvent.click(within(restoredDrawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(4)

    const priceDialog = screen.getByRole('dialog', { name: /ticket price changed/i })
    fireEvent.click(within(priceDialog).getByRole('button', { name: /^confirm new price$/i }))
    await flushFakeRenderCycles(3)

    const [failedCall, repricedRetryCall, confirmedCall] = findBookCalls(fetchMock, 42)
    const firstKey = getCallHeaders(failedCall).get('Idempotency-Key')
    const retryKey = getCallHeaders(repricedRetryCall).get('Idempotency-Key')
    const confirmKey = getCallHeaders(confirmedCall).get('Idempotency-Key')
    expect(firstKey).toBeTruthy()
    expect(retryKey).toBe(firstKey)
    expect(confirmKey).toBeTruthy()
    expect(confirmKey).not.toBe(retryKey)
    expect(screen.getByRole('status').textContent).toMatch(/\b950\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('20. HTTP 401 during automatic release refresh triggers session expiry and stops further refreshes', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const releaseIso = isoAfterMs(10_000)
  const scheduledEvent = makeReleaseEvent({
    id: 42,
    name: 'Expiring Session Concert',
    booking_opens_at: releaseIso,
    release_status: 'scheduled',
  })

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [scheduledEvent],
    onEventsGet: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify([scheduledEvent]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ detail: 'Authentication required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)
    expect(findEventGetCalls(fetchMock)).toHaveLength(1)

    await advanceFakeTime(10_000)
    await flushFakeRenderCycles(3)

    expect(screen.getByRole('heading', { name: /sign in to your account/i })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/session expired/i)

    const callsAfterExpiry = findEventGetCalls(fetchMock).length
    await advanceFakeTime(60_000)
    expect(findEventGetCalls(fetchMock)).toHaveLength(callsAfterExpiry)
  } finally {
    fetchMock.mockRestore()
  }
})

test('21. stale customer state blocks booking once event starts_at has passed', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const startsAt = isoAfterMs(10_000)
  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [
      makeReleaseEvent({
        id: 42,
        name: 'About To Start Show',
        starts_at: startsAt,
        booking_opens_at: null,
        release_status: 'released',
        seats_available: 10,
      }),
    ],
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const hero = findEventContainer('About To Start Show')
    fireEvent.click(within(hero).getByRole('button', { name: /^book now$/i }))
    const drawer = screen.getByRole('dialog')

    vi.setSystemTime(new Date(FIXED_NOW.getTime() + 15_000))
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(2)

    expect(findBookCalls(fetchMock)).toHaveLength(0)
    const activeDialog = screen.queryByRole('dialog')
    const pageAlertText = screen.queryByRole('alert')?.textContent ?? ''
    if (activeDialog) {
      const hasStartedNotice = /already started|event started/i.test(activeDialog.textContent ?? '')
      const bookButton = within(activeDialog).queryByRole('button', { name: /^book$/i }) as HTMLButtonElement | null
      expect(hasStartedNotice || Boolean(bookButton?.disabled)).toBe(true)
    } else {
      expect(pageAlertText).toMatch(/already started|event started/i)
    }
  } finally {
    fetchMock.mockRestore()
  }
})

test('22. existing event payloads without optional release metadata remain backward compatible', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const legacyEvent: MockCustomerEvent = {
    id: 42,
    event_code: 'EVT-LEGACY-42',
    name: 'Legacy Payload Concert',
    venue: 'Old Hall',
    category: 'music',
    starts_at: isoAfterMs(7 * 24 * 60 * 60 * 1000),
    ticket_price: '249.50',
    seats_available: 12,
  }

  const fetchMock = mockCustomerReleaseFetch({
    initialEvents: [legacyEvent],
    onEventsGet: () =>
      new Response(JSON.stringify([legacyEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  })

  try {
    await renderAndSignInWithFakeClock(fetchMock)

    const hero = findEventContainer('Legacy Payload Concert')
    expect(hero.textContent).not.toMatch(/coming soon/i)
    const bookNow = within(hero).getByRole('button', { name: /^book now$/i }) as HTMLButtonElement
    expect(bookNow.disabled).toBe(false)

    fireEvent.click(bookNow)
    const drawer = screen.getByRole('dialog')
    fireEvent.click(within(drawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(3)

    expect(findBookCalls(fetchMock, 42)).toHaveLength(1)
    expect(screen.getByRole('status').textContent).toMatch(/\b901\b/)
  } finally {
    fetchMock.mockRestore()
  }
})
