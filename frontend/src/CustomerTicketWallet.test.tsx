import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { resolveEventArtwork } from './eventArtwork'
import { formatLocalDateTime } from './formatting'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.style.overflow = ''
})

type FetchCall = Parameters<typeof fetch>

interface MockExpandedBooking {
  id: number
  event_id: number
  event_code: string
  event_name: string
  category: string
  venue: string
  starts_at: string
  tickets: number
  total_price: string
  booked_at: string
  status: 'confirmed' | 'cancelled'
  can_cancel: boolean
}

interface MockBasicBooking {
  id: number
  event_id: number
  tickets: number
  total_price: string
  booked_at: string
  status: 'confirmed' | 'cancelled'
}

type AnyMockBooking = MockExpandedBooking | MockBasicBooking

interface MockEventItem {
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

const FIXED_NOW = new Date('2035-12-12T12:00:00.000Z')

function isoAfterMs(ms: number, base: Date = FIXED_NOW): string {
  return new Date(base.getTime() + ms).toISOString()
}

function makeExpandedBooking(
  overrides: Partial<MockExpandedBooking> = {},
): MockExpandedBooking {
  return {
    id: 14,
    event_id: 1,
    event_code: 'MUSIC001',
    event_name: 'Hyderabad Midnight Music Festival',
    category: 'music',
    venue: 'Gachibowli Stadium, Hyderabad',
    starts_at: '2035-12-31T16:30:00+00:00',
    tickets: 2,
    total_price: '2998.00',
    booked_at: '2035-12-12T12:00:00+00:00',
    status: 'confirmed',
    can_cancel: true,
    ...overrides,
  }
}

function makeDiscoveryEvent(overrides: Partial<MockEventItem> = {}): MockEventItem {
  return {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: '2035-12-28T14:30:00+00:00',
    ticket_price: '499.00',
    seats_available: 15,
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

function createDeferred<T>() {
  let resolvePromise: (value: T) => void = () => {}
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve
  })
  return { promise, resolve: resolvePromise }
}

function mockTicketWalletFetch(options?: {
  accounts?: Record<string, string>
  bookingsByCustomer?: Record<string, AnyMockBooking[]>
  initialBookings?: AnyMockBooking[]
  initialEvents?: MockEventItem[]
  onBookingsGet?: (context: {
    callIndex: number
    url: URL
    customerEmail: string
    headers: Headers
    bookings: AnyMockBooking[]
    setBookings: (nextBookings: AnyMockBooking[]) => void
  }) => Promise<Response> | Response
  onCancel?: (context: {
    callIndex: number
    bookingId: number
    customerEmail: string
    headers: Headers
    bookings: AnyMockBooking[]
    setBookings: (nextBookings: AnyMockBooking[]) => void
  }) => Promise<Response> | Response
  onBook?: (context: {
    callIndex: number
    eventId: number
    body: Record<string, unknown>
    headers: Headers
    events: MockEventItem[]
    setEvents: (nextEvents: MockEventItem[]) => void
  }) => Promise<Response> | Response
}) {
  const accounts = options?.accounts ?? {
    'attendee@example.com': 'fictional-wallet-token',
  }
  const tokenToEmail = new Map<string, string>(
    Object.entries(accounts).map(([email, token]) => [token, email]),
  )

  const defaultEmail = Object.keys(accounts)[0] ?? 'attendee@example.com'
  const bookingsMap = new Map<string, AnyMockBooking[]>()
  if (options?.bookingsByCustomer) {
    for (const [email, list] of Object.entries(options.bookingsByCustomer)) {
      bookingsMap.set(
        email,
        list.map((entry) => ({ ...entry })),
      )
    }
  } else {
    bookingsMap.set(
      defaultEmail,
      (options?.initialBookings ?? [makeExpandedBooking()]).map((entry) => ({ ...entry })),
    )
  }

  let events = (options?.initialEvents ?? [makeDiscoveryEvent()]).map((item) => ({ ...item }))
  let bookingsGetCount = 0
  let cancelCount = 0
  let bookCount = 0

  function resolveCustomerEmail(headers: Headers): string {
    const raw = headers.get('authorization') ?? ''
    const token = raw.replace(/^Bearer\s+/i, '')
    return tokenToEmail.get(token) ?? defaultEmail
  }

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = parseRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = getCallHeaders([input, init])

    if (url.pathname === '/api/auth/login' && method === 'POST') {
      const parsed =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as { email?: string }) : {}
      const loginEmail = parsed.email ?? defaultEmail
      const token = accounts[loginEmail] ?? accounts[defaultEmail] ?? 'fictional-wallet-token'
      return new Response(JSON.stringify({ access_token: token, token_type: 'bearer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (url.pathname === '/api/auth/me' && method === 'GET') {
      const email = resolveCustomerEmail(headers)
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (url.pathname === '/api/auth/logout' && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    if ((url.pathname === '/api/events' || url.pathname === '/api/events/search') && method === 'GET') {
      return new Response(JSON.stringify(events), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (url.pathname === '/api/bookings/me' && method === 'GET') {
      bookingsGetCount += 1
      const customerEmail = resolveCustomerEmail(headers)
      const customerBookings = bookingsMap.get(customerEmail) ?? []

      if (options?.onBookingsGet) {
        return options.onBookingsGet({
          callIndex: bookingsGetCount,
          url,
          customerEmail,
          headers,
          bookings: customerBookings,
          setBookings: (nextBookings) => {
            bookingsMap.set(customerEmail, nextBookings)
          },
        })
      }

      const includeEvent = url.searchParams.get('include_event') === 'true'
      const payload = customerBookings.map((booking) => {
        if (includeEvent || !('event_name' in booking)) {
          return booking
        }
        return {
          id: booking.id,
          event_id: booking.event_id,
          tickets: booking.tickets,
          total_price: booking.total_price,
          booked_at: booking.booked_at,
          status: booking.status,
        }
      })

      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const cancelMatch = /^\/api\/bookings\/(\d+)\/cancel$/.exec(url.pathname)
    if (cancelMatch && method === 'POST') {
      cancelCount += 1
      const bookingId = Number(cancelMatch[1])
      const customerEmail = resolveCustomerEmail(headers)
      const customerBookings = bookingsMap.get(customerEmail) ?? []

      if (options?.onCancel) {
        return options.onCancel({
          callIndex: cancelCount,
          bookingId,
          customerEmail,
          headers,
          bookings: customerBookings,
          setBookings: (nextBookings) => {
            bookingsMap.set(customerEmail, nextBookings)
          },
        })
      }

      const target = customerBookings.find((item) => item.id === bookingId)
      if (!target) {
        return new Response(JSON.stringify({ detail: 'Booking not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (target.status !== 'confirmed') {
        return new Response(JSON.stringify({ detail: 'Booking is already cancelled' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if ('starts_at' in target && Date.parse(target.starts_at) <= Date.now()) {
        return new Response(JSON.stringify({ detail: 'Event has already started' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      bookingsMap.set(
        customerEmail,
        customerBookings.map((item) =>
          item.id === bookingId
            ? {
                ...item,
                status: 'cancelled',
                ...('can_cancel' in item ? { can_cancel: false } : {}),
              }
            : item,
        ),
      )

      return new Response(JSON.stringify({ id: bookingId, status: 'cancelled' }), {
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

      return new Response(JSON.stringify({ id: 500 + bookCount }), {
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

function findBookingsGetCalls(fetchMock: ReturnType<typeof mockTicketWalletFetch>): FetchCall[] {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    return method === 'GET' && parseRequestUrl(input).pathname === '/api/bookings/me'
  })
}

function findSingleEventGetCalls(fetchMock: ReturnType<typeof mockTicketWalletFetch>): FetchCall[] {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    return method === 'GET' && /^\/api\/events\/\d+$/.test(parseRequestUrl(input).pathname)
  })
}

function findCancelCalls(
  fetchMock: ReturnType<typeof mockTicketWalletFetch>,
  bookingId?: number,
): FetchCall[] {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const { pathname } = parseRequestUrl(input)
    if (method !== 'POST') {
      return false
    }
    return bookingId !== undefined
      ? pathname === `/api/bookings/${bookingId}/cancel`
      : /^\/api\/bookings\/\d+\/cancel$/.test(pathname)
  })
}

function findBookCalls(
  fetchMock: ReturnType<typeof mockTicketWalletFetch>,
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

async function flushFakeRenderCycles(cycles = 4) {
  for (let index = 0; index < cycles; index += 1) {
    await advanceFakeTime(0)
  }
}

async function signInCustomer(email = 'attendee@example.com', shouldRender = true) {
  if (shouldRender) {
    render(<App />)
  }
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/password/i), {
    target: { value: 'correct-horse-battery-staple' },
  })
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }))
  await flushFakeRenderCycles(4)
  expect(screen.getByRole('heading', { name: /^upcoming events$/i })).toBeTruthy()
}

async function openTicketWallet() {
  fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
  await flushFakeRenderCycles(4)
  return getWalletSection()
}

function getWalletSection(): HTMLElement {
  const heading = screen.getByRole('heading', { name: /^my bookings$/i })
  const container = heading.closest<HTMLElement>('section, main')
  expect(container).not.toBeNull()
  if (!container) {
    throw new Error('Expected My Bookings heading inside a section or main element')
  }
  return container
}

function findTicketCardByBookingId(walletSection: HTMLElement, bookingId: number): HTMLElement {
  const idMatches = within(walletSection).getAllByText(new RegExp(`#${bookingId}\\b`))
  const card =
    idMatches
      .map((match) => match.closest<HTMLElement>('li, article'))
      .find((candidate): candidate is HTMLElement => candidate !== null) ?? null
  expect(card).not.toBeNull()
  if (!card) {
    throw new Error(`Expected booking #${bookingId} inside a ticket list item or article`)
  }
  return card
}

test('1. My Bookings requests /api/bookings/me?include_event=true with bearer token and avoids per-booking event requests', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const accessToken = 'fictional-expanded-wallet-token'
  const fetchMock = mockTicketWalletFetch({
    accounts: { 'attendee@example.com': accessToken },
    initialBookings: [
      makeExpandedBooking({ id: 14, event_id: 1 }),
      makeExpandedBooking({ id: 15, event_id: 2, event_name: 'Tech Meetup' }),
    ],
  })

  try {
    await signInCustomer()
    await openTicketWallet()

    const getCalls = findBookingsGetCalls(fetchMock)
    expect(getCalls).toHaveLength(1)
    const call = getCalls[0]
    expect(parseRequestUrl(call[0]).searchParams.get('include_event')).toBe('true')
    expect(getCallHeaders(call).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(findSingleEventGetCalls(fetchMock)).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('2. ticket cards show event name heading, venue, category, formatted dates, Indian currency grouping, and Free admission', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const concertBooking = makeExpandedBooking({
    id: 14,
    event_id: 1,
    event_name: 'Hyderabad Midnight Music Festival',
    category: 'music',
    venue: 'Gachibowli Stadium, Hyderabad',
    starts_at: '2035-12-31T16:30:00+00:00',
    booked_at: '2035-12-12T12:00:00+00:00',
    tickets: 2,
    total_price: '2998.00',
    status: 'confirmed',
  })

  const galaBooking = makeExpandedBooking({
    id: 29,
    event_id: 3,
    event_name: 'New Year Philharmonic Box',
    category: 'concert',
    venue: 'Shilpakala Vedika',
    starts_at: '2036-01-15T14:00:00+00:00',
    booked_at: '2035-12-12T10:30:00+00:00',
    tickets: 5,
    total_price: '125000.00',
    status: 'confirmed',
  })

  const freeBooking = makeExpandedBooking({
    id: 31,
    event_id: 4,
    event_name: 'Community Symphony in the Park',
    category: 'music',
    venue: 'KBR Park Lawn',
    starts_at: '2036-01-20T12:00:00+00:00',
    booked_at: '2035-12-11T09:00:00+00:00',
    tickets: 3,
    total_price: '0.00',
    status: 'confirmed',
  })

  const fetchMock = mockTicketWalletFetch({
    initialBookings: [concertBooking, galaBooking, freeBooking],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    const firstCard = findTicketCardByBookingId(wallet, 14)
    expect(within(firstCard).getByRole('heading', { name: concertBooking.event_name })).toBeTruthy()
    expect(firstCard.textContent).toContain(concertBooking.venue)
    expect(within(firstCard).getByText(/^music$/i)).toBeTruthy()
    expect(firstCard.textContent).toContain(formatLocalDateTime(concertBooking.starts_at))
    expect(firstCard.textContent).toContain(formatLocalDateTime(concertBooking.booked_at))
    expect(within(firstCard).getByText(/^2\s+tickets$/i)).toBeTruthy()
    expect(firstCard.textContent).toMatch(/2,998\.00/)

    const galaCard = findTicketCardByBookingId(wallet, 29)
    expect(within(galaCard).getByRole('heading', { name: galaBooking.event_name })).toBeTruthy()
    expect(galaCard.textContent).toMatch(/1,25,000\.00/)

    const freeCard = findTicketCardByBookingId(wallet, 31)
    expect(within(freeCard).getByRole('heading', { name: freeBooking.event_name })).toBeTruthy()
    expect(within(freeCard).getByText(/\bfree(?:\s+admission)?\b/i)).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('3. wallet reflects updated event venue and start time while preserving original historical total without recalculating', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const updatedVenue = 'Oakridge Grand Hall'
  const updatedStartsAt = '2036-01-05T15:30:00+00:00'

  const fetchMock = mockTicketWalletFetch({
    initialEvents: [
      makeDiscoveryEvent({
        id: 1,
        name: 'Hyderabad Midnight Music Festival',
        venue: updatedVenue,
        starts_at: updatedStartsAt,
        ticket_price: '4999.00',
      }),
    ],
    initialBookings: [
      makeExpandedBooking({
        id: 14,
        event_id: 1,
        event_name: 'Hyderabad Midnight Music Festival',
        venue: updatedVenue,
        starts_at: updatedStartsAt,
        tickets: 2,
        total_price: '499.00',
      }),
    ],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()
    const card = findTicketCardByBookingId(wallet, 14)

    expect(card.textContent).toContain(updatedVenue)
    expect(card.textContent).toContain(formatLocalDateTime(updatedStartsAt))
    expect(card.textContent).toMatch(/499\.00/)
    expect(card.textContent).not.toMatch(/9,998\.00/)
    expect(findSingleEventGetCalls(fetchMock)).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('4. wallet filters All Bookings, Upcoming, Past, and Cancelled show accurate records, counts, order, and zero extra mutations', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const bookings: MockExpandedBooking[] = [
    makeExpandedBooking({
      id: 301,
      event_id: 10,
      event_name: 'Upcoming Indie Night',
      starts_at: isoAfterMs(5 * 24 * 60 * 60 * 1000),
      booked_at: '2035-12-12T10:00:00+00:00',
      status: 'confirmed',
      can_cancel: true,
    }),
    makeExpandedBooking({
      id: 302,
      event_id: 11,
      event_name: 'Second Upcoming Show',
      starts_at: isoAfterMs(8 * 24 * 60 * 60 * 1000),
      booked_at: '2035-12-12T09:00:00+00:00',
      status: 'confirmed',
      can_cancel: true,
    }),
    makeExpandedBooking({
      id: 205,
      event_id: 12,
      event_name: 'Yesterday Jazz Encore',
      starts_at: isoAfterMs(-2 * 60 * 60 * 1000),
      booked_at: '2035-12-11T15:00:00+00:00',
      status: 'confirmed',
      can_cancel: false,
    }),
    makeExpandedBooking({
      id: 109,
      event_id: 13,
      event_name: 'Cancelled Future Concert',
      starts_at: isoAfterMs(10 * 24 * 60 * 60 * 1000),
      booked_at: '2035-12-11T12:00:00+00:00',
      status: 'cancelled',
      can_cancel: false,
    }),
    makeExpandedBooking({
      id: 102,
      event_id: 14,
      event_name: 'Cancelled Past Meetup',
      starts_at: isoAfterMs(-24 * 60 * 60 * 1000),
      booked_at: '2035-12-10T10:00:00+00:00',
      status: 'cancelled',
      can_cancel: false,
    }),
  ]

  const fetchMock = mockTicketWalletFetch({ initialBookings: bookings })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    const allButton = within(wallet).getByRole('button', { name: /all bookings/i })
    const upcomingButton = within(wallet).getByRole('button', { name: /upcoming/i })
    const pastButton = within(wallet).getByRole('button', { name: /past/i })
    const cancelledButton = within(wallet).getByRole('button', { name: /cancelled/i })

    expect(allButton.textContent).toMatch(/(?:^|\D)5(?:\D|$)/)
    expect(upcomingButton.textContent).toMatch(/(?:^|\D)2(?:\D|$)/)
    expect(pastButton.textContent).toMatch(/(?:^|\D)1(?:\D|$)/)
    expect(cancelledButton.textContent).toMatch(/(?:^|\D)2(?:\D|$)/)

    const orderedCards = [301, 302, 205, 109, 102].map((bookingId) =>
      findTicketCardByBookingId(wallet, bookingId),
    )
    for (let index = 0; index < orderedCards.length - 1; index += 1) {
      expect(
        orderedCards[index].compareDocumentPosition(orderedCards[index + 1]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    }

    fireEvent.click(upcomingButton)
    expect(within(wallet).getByText('Upcoming Indie Night')).toBeTruthy()
    expect(within(wallet).getByText('Second Upcoming Show')).toBeTruthy()
    expect(within(wallet).queryByText('Yesterday Jazz Encore')).toBeNull()
    expect(within(wallet).queryByText('Cancelled Future Concert')).toBeNull()
    expect(within(wallet).queryByText('Cancelled Past Meetup')).toBeNull()

    fireEvent.click(pastButton)
    expect(within(wallet).getByText('Yesterday Jazz Encore')).toBeTruthy()
    expect(within(wallet).queryByText('Upcoming Indie Night')).toBeNull()
    expect(within(wallet).queryByText('Cancelled Future Concert')).toBeNull()

    fireEvent.click(cancelledButton)
    expect(within(wallet).getByText('Cancelled Future Concert')).toBeTruthy()
    expect(within(wallet).getByText('Cancelled Past Meetup')).toBeTruthy()
    expect(within(wallet).queryByText('Upcoming Indie Night')).toBeNull()
    expect(within(wallet).queryByText('Yesterday Jazz Encore')).toBeNull()

    fireEvent.click(allButton)
    expect(within(wallet).getByText('Upcoming Indie Night')).toBeTruthy()
    expect(within(wallet).getByText('Yesterday Jazz Encore')).toBeTruthy()
    expect(within(wallet).getByText('Cancelled Future Concert')).toBeTruthy()

    expect(findCancelCalls(fetchMock)).toHaveLength(0)
    expect(findBookCalls(fetchMock)).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('5. multiple bookings for the same event keep independent references, quantities, totals, and cancellation state', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const fetchMock = mockTicketWalletFetch({
    initialBookings: [
      makeExpandedBooking({
        id: 18,
        event_id: 1,
        event_name: 'Hyderabad Midnight Music Festival',
        tickets: 5,
        total_price: '7495.00',
        booked_at: '2035-12-12T11:30:00+00:00',
        status: 'confirmed',
        can_cancel: true,
      }),
      makeExpandedBooking({
        id: 14,
        event_id: 1,
        event_name: 'Hyderabad Midnight Music Festival',
        tickets: 2,
        total_price: '2998.00',
        booked_at: '2035-12-12T10:00:00+00:00',
        status: 'confirmed',
        can_cancel: true,
      }),
    ],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    const card18 = findTicketCardByBookingId(wallet, 18)
    const card14 = findTicketCardByBookingId(wallet, 14)

    expect(within(card18).getByText(/^5\s+tickets$/i)).toBeTruthy()
    expect(card18.textContent).toMatch(/7,495\.00/)
    expect(within(card14).getByText(/^2\s+tickets$/i)).toBeTruthy()
    expect(card14.textContent).toMatch(/2,998\.00/)

    fireEvent.click(within(card14).getByRole('button', { name: /^cancel booking$/i }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /^confirm cancellation$/i }))
    await flushFakeRenderCycles(4)

    expect(findCancelCalls(fetchMock, 14)).toHaveLength(1)
    expect(findCancelCalls(fetchMock, 18)).toHaveLength(0)
    expect(within(findTicketCardByBookingId(wallet, 14)).queryByRole('button', { name: /^cancel booking$/i })).toBeNull()
    expect(within(findTicketCardByBookingId(wallet, 18)).getByRole('button', { name: /^cancel booking$/i })).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test.each([
  {
    scenario: 'confirmed future booking with can_cancel=true',
    booking: makeExpandedBooking({
      id: 401,
      status: 'confirmed',
      starts_at: isoAfterMs(24 * 60 * 60 * 1000),
      can_cancel: true,
    }),
    expectCancelable: true,
  },
  {
    scenario: 'cancelled booking even when event is in the future',
    booking: makeExpandedBooking({
      id: 402,
      status: 'cancelled',
      starts_at: isoAfterMs(24 * 60 * 60 * 1000),
      can_cancel: false,
    }),
    expectCancelable: false,
  },
  {
    scenario: 'confirmed booking for a started past event',
    booking: makeExpandedBooking({
      id: 403,
      status: 'confirmed',
      starts_at: isoAfterMs(-60 * 60 * 1000),
      can_cancel: false,
    }),
    expectCancelable: false,
  },
  {
    scenario: 'confirmed future booking when backend returns can_cancel=false',
    booking: makeExpandedBooking({
      id: 404,
      status: 'confirmed',
      starts_at: isoAfterMs(24 * 60 * 60 * 1000),
      can_cancel: false,
    }),
    expectCancelable: false,
  },
])('6. cancellation button availability respects eligibility ($scenario)', async ({ booking, expectCancelable }) => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const fetchMock = mockTicketWalletFetch({ initialBookings: [booking] })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()
    const card = findTicketCardByBookingId(wallet, booking.id)
    const cancelButton = within(card).queryByRole('button', { name: /^cancel booking$/i })

    if (expectCancelable) {
      expect(cancelButton).not.toBeNull()
    } else {
      expect(cancelButton).toBeNull()
    }
  } finally {
    fetchMock.mockRestore()
  }
})

test('7. cancellation eligibility updates automatically when event start boundary passes while viewing the wallet', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const startsAt = isoAfterMs(10_000)
  const fetchMock = mockTicketWalletFetch({
    initialBookings: [
      makeExpandedBooking({
        id: 505,
        event_name: 'Boundary Concert',
        starts_at: startsAt,
        status: 'confirmed',
        can_cancel: true,
      }),
    ],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    const upcomingTabBefore = within(wallet).getByRole('button', { name: /upcoming/i })
    expect(upcomingTabBefore.textContent).toMatch(/(?:^|\D)1(?:\D|$)/)
    expect(within(findTicketCardByBookingId(wallet, 505)).getByRole('button', { name: /^cancel booking$/i })).toBeTruthy()

    await advanceFakeTime(15_000)
    await flushFakeRenderCycles(2)

    const cardAfter = findTicketCardByBookingId(wallet, 505)
    expect(within(cardAfter).queryByRole('button', { name: /^cancel booking$/i })).toBeNull()
    expect(within(wallet).getByRole('button', { name: /past/i }).textContent).toMatch(/(?:^|\D)1(?:\D|$)/)
    expect(findCancelCalls(fetchMock)).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('8. cancellation dialog identifies event, reference, and quantity, supports Escape/Keep booking, and restores focus', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const fetchMock = mockTicketWalletFetch({
    initialBookings: [
      makeExpandedBooking({
        id: 14,
        event_name: 'Hyderabad Midnight Music Festival',
        tickets: 3,
      }),
    ],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()
    const card = findTicketCardByBookingId(wallet, 14)
    const cancelTrigger = within(card).getByRole('button', { name: /^cancel booking$/i })

    fireEvent.click(cancelTrigger)
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('Hyderabad Midnight Music Festival')
    expect(dialog.textContent).toMatch(/#14\b/)
    expect(dialog.textContent).toMatch(/3\s+tickets/i)

    const keepButton = within(dialog).getByRole('button', { name: /^keep booking$/i })
    expect(within(dialog).getByRole('button', { name: /^confirm cancellation$/i })).toBeTruthy()

    fireEvent.click(keepButton)
    await flushFakeRenderCycles(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(findCancelCalls(fetchMock)).toHaveLength(0)
    expect(document.activeElement).toBe(cancelTrigger)

    fireEvent.click(cancelTrigger)
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await flushFakeRenderCycles(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(findCancelCalls(fetchMock)).toHaveLength(0)
    expect(document.activeElement).toBe(cancelTrigger)
  } finally {
    fetchMock.mockRestore()
  }
})

test('9. confirming cancellation prevents duplicate requests while pending and updates status and filter counts', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const deferredCancel = createDeferred<Response>()

  const fetchMock = mockTicketWalletFetch({
    initialBookings: [
      makeExpandedBooking({ id: 14, event_name: 'Hyderabad Midnight Music Festival', status: 'confirmed', can_cancel: true }),
      makeExpandedBooking({ id: 18, event_name: 'Acoustic Encore', status: 'confirmed', can_cancel: true }),
    ],
    onCancel: () => deferredCancel.promise,
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    expect(within(wallet).getByRole('button', { name: /upcoming/i }).textContent).toMatch(/(?:^|\D)2(?:\D|$)/)
    expect(within(wallet).getByRole('button', { name: /cancelled/i }).textContent).toMatch(/(?:^|\D)0(?:\D|$)/)

    const card14 = findTicketCardByBookingId(wallet, 14)
    fireEvent.click(within(card14).getByRole('button', { name: /^cancel booking$/i }))
    const dialog = screen.getByRole('dialog')
    const confirmButton = within(dialog).getByRole('button', { name: /^confirm cancellation$/i })

    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)

    expect(findCancelCalls(fetchMock, 14)).toHaveLength(1)

    deferredCancel.resolve(
      new Response(JSON.stringify({ id: 14, status: 'cancelled' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await flushFakeRenderCycles(4)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(within(wallet).getByRole('button', { name: /upcoming/i }).textContent).toMatch(/(?:^|\D)1(?:\D|$)/)
    expect(within(wallet).getByRole('button', { name: /cancelled/i }).textContent).toMatch(/(?:^|\D)1(?:\D|$)/)
    const updatedCard14 = findTicketCardByBookingId(wallet, 14)
    expect(within(updatedCard14).getByText(/^cancelled$/i)).toBeTruthy()
    expect(within(updatedCard14).queryByRole('button', { name: /^cancel booking$/i })).toBeNull()
  } finally {
    deferredCancel.resolve(
      new Response(JSON.stringify({ id: 14, status: 'cancelled' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fetchMock.mockRestore()
  }
})

test('10. cancellation handles 409 conflict with alert and refresh, network retry cleanly, and 401 session expiration', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const conflictFetch = mockTicketWalletFetch({
    initialBookings: [makeExpandedBooking({ id: 73, status: 'confirmed', can_cancel: true })],
    onCancel: ({ setBookings, bookings }) => {
      setBookings(
        bookings.map((item) =>
          item.id === 73
            ? { ...item, status: 'confirmed', ...('can_cancel' in item ? { can_cancel: false } : {}) }
            : item,
        ),
      )
      return new Response(JSON.stringify({ detail: 'Event has already started' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()
    const callsBeforeConflict = findBookingsGetCalls(conflictFetch).length

    fireEvent.click(within(findTicketCardByBookingId(wallet, 73)).getByRole('button', { name: /^cancel booking$/i }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^confirm cancellation$/i }))
    await flushFakeRenderCycles(4)

    expect(screen.getByRole('alert').textContent).toMatch(/already started/i)
    expect(findBookingsGetCalls(conflictFetch).length).toBeGreaterThan(callsBeforeConflict)
  } finally {
    conflictFetch.mockRestore()
  }

  cleanup()

  const retryFetch = mockTicketWalletFetch({
    initialBookings: [makeExpandedBooking({ id: 74, status: 'confirmed', can_cancel: true })],
    onCancel: ({ callIndex, setBookings, bookings }) => {
      if (callIndex === 1) {
        throw new TypeError('Failed to fetch')
      }
      setBookings(
        bookings.map((item) =>
          item.id === 74
            ? { ...item, status: 'cancelled', ...('can_cancel' in item ? { can_cancel: false } : {}) }
            : item,
        ),
      )
      return new Response(JSON.stringify({ id: 74, status: 'cancelled' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    fireEvent.click(within(findTicketCardByBookingId(wallet, 74)).getByRole('button', { name: /^cancel booking$/i }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /^confirm cancellation$/i }))
    await flushFakeRenderCycles(3)

    expect(within(dialog).getByRole('alert')).toBeTruthy()
    expect(within(findTicketCardByBookingId(wallet, 74)).getByText(/^confirmed$/i)).toBeTruthy()

    fireEvent.click(within(dialog).getByRole('button', { name: /^confirm cancellation$/i }))
    await flushFakeRenderCycles(4)

    expect(findCancelCalls(retryFetch, 74)).toHaveLength(2)
    expect(within(findTicketCardByBookingId(wallet, 74)).getByText(/^cancelled$/i)).toBeTruthy()
  } finally {
    retryFetch.mockRestore()
  }

  cleanup()

  const expiredFetch = mockTicketWalletFetch({
    initialBookings: [makeExpandedBooking({ id: 75, status: 'confirmed', can_cancel: true })],
    onCancel: () =>
      new Response(JSON.stringify({ detail: 'Authentication required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    fireEvent.click(within(findTicketCardByBookingId(wallet, 75)).getByRole('button', { name: /^cancel booking$/i }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^confirm cancellation$/i }))
    await flushFakeRenderCycles(4)

    expect(screen.getByRole('heading', { name: /sign in to your account/i })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/session expired/i)
  } finally {
    expiredFetch.mockRestore()
  }
})

test('11. empty wallet provides Explore Events action and empty individual filter states explain missing items cleanly', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const emptyWalletFetch = mockTicketWalletFetch({ initialBookings: [] })
  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    expect(within(wallet).getByText(/no bookings yet/i)).toBeTruthy()
    const exploreAction = within(wallet).getByRole('button', { name: /^explore events$/i })
    fireEvent.click(exploreAction)
    await flushFakeRenderCycles(3)
    expect(screen.getByRole('heading', { name: /^upcoming events$/i })).toBeTruthy()
  } finally {
    emptyWalletFetch.mockRestore()
  }

  cleanup()

  const upcomingOnlyFetch = mockTicketWalletFetch({
    initialBookings: [
      makeExpandedBooking({
        id: 14,
        status: 'confirmed',
        starts_at: isoAfterMs(5 * 24 * 60 * 60 * 1000),
        can_cancel: true,
      }),
    ],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    fireEvent.click(within(wallet).getByRole('button', { name: /past/i }))
    expect(within(wallet).getByText(/no past/i)).toBeTruthy()
    expect(within(wallet).getByRole('button', { name: /all bookings/i })).toBeTruthy()

    fireEvent.click(within(wallet).getByRole('button', { name: /cancelled/i }))
    expect(within(wallet).getByText(/no cancelled/i)).toBeTruthy()
  } finally {
    upcomingOnlyFetch.mockRestore()
  }
})

test('12. loading and error states are accessible and Retry reloads ticket history', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const deferredFirstLoad = createDeferred<Response>()

  const fetchMock = mockTicketWalletFetch({
    onBookingsGet: ({ callIndex }) => {
      if (callIndex === 1) {
        return deferredFirstLoad.promise
      }
      return new Response(
        JSON.stringify([
          makeExpandedBooking({ id: 91, event_name: 'Recovered Arena Concert' }),
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    },
  })

  try {
    await signInCustomer()
    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await flushFakeRenderCycles(2)

    expect(screen.getByRole('status').textContent).toMatch(/loading/i)

    deferredFirstLoad.resolve(
      new Response(JSON.stringify({ detail: 'Service error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await flushFakeRenderCycles(3)

    const wallet = getWalletSection()
    expect(within(wallet).getByRole('alert')).toBeTruthy()
    fireEvent.click(within(wallet).getByRole('button', { name: /^retry$/i }))
    await flushFakeRenderCycles(4)

    expect(within(getWalletSection()).getByRole('heading', { name: 'Recovered Arena Concert' })).toBeTruthy()
  } finally {
    deferredFirstLoad.resolve(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fetchMock.mockRestore()
  }
})

test('13. switching accounts never exposes prior customer bookings and ignores delayed responses from earlier sessions', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)
  const aliceDeferred = createDeferred<Response>()

  const fetchMock = mockTicketWalletFetch({
    accounts: {
      'alice@example.com': 'fictional-alice-wallet-token',
      'bob@example.com': 'fictional-bob-wallet-token',
    },
    bookingsByCustomer: {
      'alice@example.com': [
        makeExpandedBooking({ id: 601, event_name: 'Alice Secret Festival' }),
      ],
      'bob@example.com': [
        makeExpandedBooking({ id: 702, event_name: 'Bob Live Gala' }),
      ],
    },
    onBookingsGet: ({ customerEmail, bookings }) => {
      if (customerEmail === 'alice@example.com') {
        return aliceDeferred.promise
      }
      return new Response(JSON.stringify(bookings), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await signInCustomer('alice@example.com')
    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await flushFakeRenderCycles(2)

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))
    await flushFakeRenderCycles(3)
    expect(screen.getByRole('heading', { name: /sign in to your account/i })).toBeTruthy()

    await signInCustomer('bob@example.com', false)
    const bobWallet = await openTicketWallet()
    expect(within(bobWallet).getByRole('heading', { name: 'Bob Live Gala' })).toBeTruthy()
    expect(screen.queryByText('Alice Secret Festival')).toBeNull()

    aliceDeferred.resolve(
      new Response(
        JSON.stringify([makeExpandedBooking({ id: 601, event_name: 'Alice Secret Festival' })]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    )
    await flushFakeRenderCycles(3)

    expect(within(getWalletSection()).getByRole('heading', { name: 'Bob Live Gala' })).toBeTruthy()
    expect(screen.queryByText('Alice Secret Festival')).toBeNull()
  } finally {
    aliceDeferred.resolve(
      new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fetchMock.mockRestore()
  }
})

test('14. navigating between Explore Events and My Bookings preserves unresolved booking retry and quantity', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const fetchMock = mockTicketWalletFetch({
    initialEvents: [
      makeDiscoveryEvent({
        id: 42,
        name: 'Hyderabad Jazz Night',
        ticket_price: '499.00',
        seats_available: 12,
      }),
    ],
    initialBookings: [],
    onBook: ({ callIndex }) => {
      if (callIndex === 1) {
        return new Response(JSON.stringify({ detail: 'Temporary gateway failure' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(JSON.stringify({ id: 912 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  })

  try {
    await signInCustomer()
    fireEvent.click(screen.getByRole('button', { name: /^book now$/i }))
    const initialDrawer = screen.getByRole('dialog')
    fireEvent.change(within(initialDrawer).getByLabelText(/^tickets$/i), { target: { value: '3' } })
    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(3)
    expect(within(initialDrawer).getByRole('alert')).toBeTruthy()

    fireEvent.click(within(initialDrawer).getByRole('button', { name: /^cancel$/i }))
    await openTicketWallet()

    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^explore events$/i }))
    await flushFakeRenderCycles(4)

    fireEvent.click(screen.getByRole('button', { name: /^book now$/i }))
    const restoredDrawer = screen.getByRole('dialog')
    expect((within(restoredDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement).value).toBe('3')
    fireEvent.click(within(restoredDrawer).getByRole('button', { name: /^book$/i }))
    await flushFakeRenderCycles(4)

    const [firstBookCall, retryBookCall] = findBookCalls(fetchMock, 42)
    const firstKey = getCallHeaders(firstBookCall).get('Idempotency-Key')
    const retryKey = getCallHeaders(retryBookCall).get('Idempotency-Key')
    expect(firstKey).toBeTruthy()
    expect(retryKey).toBe(firstKey)
    expect(screen.getByRole('status').textContent).toMatch(/\b912\b/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('15. ticket cards render category artwork with fallback and gracefully support legacy basic payloads', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(FIXED_NOW)

  const expectedFallbackSrc = resolveEventArtwork('unmapped-genre')
  const fetchMock = mockTicketWalletFetch({
    initialBookings: [
      makeExpandedBooking({
        id: 801,
        event_id: 50,
        event_name: 'Experimental Soundscapes',
        category: 'unmapped-genre',
        status: 'confirmed',
      }),
      {
        id: 802,
        event_id: 51,
        tickets: 2,
        total_price: '499.00',
        booked_at: '2035-12-11T10:00:00+00:00',
        status: 'confirmed',
      },
    ],
  })

  try {
    await signInCustomer()
    const wallet = await openTicketWallet()

    const artworkCard = findTicketCardByBookingId(wallet, 801)
    const image = artworkCard.querySelector<HTMLImageElement>('img')
    expect(image).not.toBeNull()
    expect(image?.getAttribute('src')).toBe(expectedFallbackSrc)

    const legacyCard = findTicketCardByBookingId(wallet, 802)
    expect(legacyCard.textContent).toMatch(/499\.00/)
    expect(legacyCard.textContent).toMatch(/2\s+tickets/i)
    expect(within(legacyCard).getByText(/^confirmed$/i)).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})
