import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('renders the Event Ticket Booking heading', () => {
  render(<App />)

  expect(screen.getByRole('heading', { name: 'Event Ticket Booking', level: 1 })).toBeTruthy()
})

test('signs in by posting email and password as JSON to /api/auth/login', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({ access_token: 'test-bearer-token', token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
  )

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/auth/login')
    expect(options?.method?.toUpperCase()).toBe('POST')
    expect(new Headers(options?.headers).get('content-type')).toMatch(/application\/json/i)

    const body = options?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({ email, password })
  } finally {
    fetchMock.mockRestore()
  }
})

test('first-time visitor opens Create account form and registers via POST /api/auth/register', async () => {
  const email = 'new-visitor@example.com'
  const password = 'amber-stage-new-passphrase'
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () =>
      new Response(JSON.stringify({ email }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      }),
  )

  try {
    render(<App />)

    fireEvent.click(screen.getByRole('button', { name: /create account/i }))

    const registrationForm = screen.getByRole('form', { name: /create.*account/i })
    const formScope = within(registrationForm)

    fireEvent.change(formScope.getByLabelText(/^email$/i), { target: { value: email } })
    fireEvent.change(formScope.getByLabelText(/^password$/i), { target: { value: password } })
    fireEvent.click(formScope.getByRole('button', { name: /create.*account|register|sign up/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/auth/register')
    expect(options?.method?.toUpperCase()).toBe('POST')
    expect(new Headers(options?.headers).get('content-type')).toMatch(/application\/json/i)

    const body = options?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({ email, password })
  } finally {
    fetchMock.mockRestore()
  }
})

test('signed-in customer reaches the Upcoming events dashboard loaded with the bearer token', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-session-bearer-token'
  const upcomingEvent = {
    id: 1,
    event_code: 'EVT-HYD-01',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const [requestPathname, rawQuery = ''] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestPathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([upcomingEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      const loginCall = fetchMock.mock.calls.find(
        ([url, options]) =>
          url === '/api/auth/login' && (options?.method ?? 'GET').toUpperCase() === 'POST',
      )
      expect(loginCall).toBeDefined()
    })

    const dashboardHeading = await screen.findByRole('heading', { name: /^upcoming events$/i })
    const eventName = await screen.findByText('Hyderabad Jazz Night')
    const eventVenue = await screen.findByText(/City Hall/)

    expect(dashboardHeading.compareDocumentPosition(eventName) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dashboardHeading.compareDocumentPosition(eventVenue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const eventsCall = fetchMock.mock.calls.find(([url, options]) => {
      const requestUrl =
        typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
      const [pathname, rawQuery = ''] = requestUrl.split('?')
      return (
        pathname === '/api/events' &&
        new URLSearchParams(rawQuery).get('include_release') === 'true' &&
        (options?.method ?? 'GET').toUpperCase() === 'GET'
      )
    })
    expect(eventsCall).toBeDefined()
    if (!eventsCall) {
      throw new Error('Expected GET /api/events to be called')
    }
    expect(new Headers(eventsCall[1]?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
  } finally {
    fetchMock.mockRestore()
  }
})

test('signed-in customer searches upcoming events by name from the dashboard', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-search-bearer-token'
  const jazzEvent = {
    id: 1,
    event_code: 'EVT-HYD-01',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }
  const techEvent = {
    id: 2,
    event_code: 'EVT-TECH-02',
    name: 'Tech Meetup',
    venue: 'Innovation Hub',
    category: 'tech',
    starts_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '99.00',
    seats_available: 20,
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const [requestPathname, rawQuery = ''] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestPathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([jazzEvent, techEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestPathname === '/api/events/search' && method === 'GET') {
      const searchParams = new URLSearchParams(rawQuery)
      if (searchParams.get('name') === 'jazz' && searchParams.get('include_release') === 'true') {
        return new Response(JSON.stringify([jazzEvent]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByText('Hyderabad Jazz Night')
    await screen.findByText('Tech Meetup')

    fireEvent.change(screen.getByLabelText(/^event name$/i), { target: { value: 'jazz' } })
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    const findJazzSearchCall = () =>
      fetchMock.mock.calls.find(([url, options]) => {
        const requestUrl =
          typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
        const [pathname, rawQuery = ''] = requestUrl.split('?')
        const params = new URLSearchParams(rawQuery)
        return (
          pathname === '/api/events/search' &&
          params.get('name') === 'jazz' &&
          params.get('include_release') === 'true' &&
          (options?.method ?? 'GET').toUpperCase() === 'GET'
        )
      })

    await waitFor(() => {
      expect(findJazzSearchCall()).toBeDefined()
    })

    const searchCall = findJazzSearchCall()
    if (!searchCall) {
      throw new Error('Expected GET /api/events/search?name=jazz to be called')
    }
    expect(new Headers(searchCall[1]?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await waitFor(() => {
      expect(screen.queryByText('Tech Meetup')).toBeNull()
    })
    expect(screen.getByText('Hyderabad Jazz Night')).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('signed-in customer filters upcoming events using all combined search filters', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-combined-filter-token'
  const fromDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const toDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const concertEvent = {
    id: 1,
    event_code: 'EVT-HYD-01',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'concert',
    starts_at: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }
  const techEvent = {
    id: 2,
    event_code: 'EVT-TECH-02',
    name: 'Tech Meetup',
    venue: 'Innovation Hub',
    category: 'tech',
    starts_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '99.00',
    seats_available: 20,
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname, rawQuery = ''] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      pathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([concertEvent, techEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events/search' && method === 'GET') {
      return new Response(JSON.stringify([concertEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByText('Hyderabad Jazz Night')
    await screen.findByText('Tech Meetup')

    fireEvent.click(screen.getByRole('button', { name: /^filters/i }))

    fireEvent.change(screen.getByLabelText(/^venue$/i), { target: { value: 'City Hall' } })
    fireEvent.change(screen.getByLabelText(/^category$/i), { target: { value: 'concert' } })
    fireEvent.change(screen.getByLabelText(/^from date$/i), { target: { value: fromDate } })
    fireEvent.change(screen.getByLabelText(/^to date$/i), { target: { value: toDate } })
    fireEvent.change(screen.getByLabelText(/^minimum price$/i), { target: { value: '100' } })
    fireEvent.change(screen.getByLabelText(/^maximum price$/i), { target: { value: '250' } })
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    const findSearchCall = () =>
      fetchMock.mock.calls.find(([url, options]) => {
        const requestUrl =
          typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
        return (
          requestUrl.split('?')[0] === '/api/events/search' &&
          (options?.method ?? 'GET').toUpperCase() === 'GET'
        )
      })

    await waitFor(() => {
      expect(findSearchCall()).toBeDefined()
    })

    const searchCall = findSearchCall()
    if (!searchCall) {
      throw new Error('Expected GET /api/events/search to be called')
    }

    const searchUrl =
      typeof searchCall[0] === 'string'
        ? searchCall[0]
        : searchCall[0] instanceof URL
          ? searchCall[0].pathname + searchCall[0].search
          : searchCall[0].url
    const searchParams = new URLSearchParams(searchUrl.split('?')[1] ?? '')

    expect(new Headers(searchCall[1]?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(searchParams.get('venue')).toBe('City Hall')
    expect(searchParams.get('category')).toBe('concert')
    expect(searchParams.get('date_from')).toBe(fromDate)
    expect(searchParams.get('date_to')).toBe(toDate)
    expect(searchParams.get('min_price')).toBe('100')
    expect(searchParams.get('max_price')).toBe('250')

    await waitFor(() => {
      expect(screen.queryByText('Tech Meetup')).toBeNull()
    })
    expect(screen.getByText('Hyderabad Jazz Night')).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('signed-in customer books two tickets for an upcoming event and sees confirmation', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-booking-bearer-token'
  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const [requestPathname, rawQuery = ''] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestPathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([jazzEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/events/42/book' && method === 'POST') {
      return new Response(JSON.stringify({ id: 73 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: 'Hyderabad Jazz Night' })

    expect(screen.queryByLabelText(/^tickets$/i)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^book now$/i }))

    const bookingDialog = await screen.findByRole('dialog')
    fireEvent.change(within(bookingDialog).getByLabelText(/^tickets$/i), { target: { value: '2' } })
    fireEvent.click(within(bookingDialog).getByRole('button', { name: /^book$/i }))

    const findBookCalls = () =>
      fetchMock.mock.calls.filter(([url, options]) => {
        const requestUrl =
          typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
        return (
          requestUrl === '/api/events/42/book' &&
          (options?.method ?? 'GET').toUpperCase() === 'POST'
        )
      })

    await waitFor(() => {
      expect(findBookCalls()).toHaveLength(1)
    })

    const [, bookOptions] = findBookCalls()[0]
    expect(new Headers(bookOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(new Headers(bookOptions?.headers).get('content-type')).toMatch(/application\/json/i)

    const body = bookOptions?.body
    expect(typeof body).toBe('string')
    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({
      tickets: 2,
      expected_ticket_price: '249.50',
      expected_venue: jazzEvent.venue,
      expected_starts_at: jazzEvent.starts_at,
    })

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/book|confirm/i)
    expect(confirmation.textContent).toMatch(/\b73\b/)
    expect(findBookCalls()).toHaveLength(1)
  } finally {
    fetchMock.mockRestore()
  }
})

function isExpandedMyBookingsUrl(requestUrl: string): boolean {
  const parsed = new URL(requestUrl, 'http://localhost')
  return (
    parsed.pathname === '/api/bookings/me' &&
    parsed.searchParams.get('include_event') === 'true' &&
    Array.from(parsed.searchParams.keys()).length === 1
  )
}

test('signed-in customer opens My Bookings and views confirmed booking details', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-bookings-bearer-token'
  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }
  const myBooking = {
    id: 73,
    event_id: 42,
    tickets: 2,
    total_price: '499.00',
    booked_at: '2026-12-11T10:00:00+00:00',
    status: 'confirmed',
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl.split('?')[0] === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify([jazzEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (isExpandedMyBookingsUrl(requestUrl) && method === 'GET') {
      return new Response(JSON.stringify([myBooking]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^upcoming events$/i })

    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))

    const findBookingsCalls = () =>
      fetchMock.mock.calls.filter(([url, options]) => {
        const requestUrl =
          typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
        return (
          isExpandedMyBookingsUrl(requestUrl) &&
          (options?.method ?? 'GET').toUpperCase() === 'GET'
        )
      })

    await waitFor(() => {
      expect(findBookingsCalls()).toHaveLength(1)
    })

    const [, bookingsOptions] = findBookingsCalls()[0]
    expect(new Headers(bookingsOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    const bookingsHeading = await screen.findByRole('heading', { name: /my bookings/i })
    const bookingsRegion = bookingsHeading.closest<HTMLElement>('section, main')
    expect(bookingsRegion).not.toBeNull()
    if (!bookingsRegion) {
      throw new Error('Expected My Bookings heading to be inside a section or main container')
    }

    await within(bookingsRegion).findByText(/(?:^|\b|#)73\b/)
    expect(
      within(bookingsRegion).getByText(/^(?:tickets:\s*)?2(?:\s+tickets?)?$/i),
    ).toBeTruthy()
    expect(within(bookingsRegion).getByText(/499\.00/)).toBeTruthy()
    expect(within(bookingsRegion).getAllByText(/\bconfirmed\b/i).length).toBeGreaterThan(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('signed-in customer cancels a confirmed booking after confirmation dialog', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-cancel-bearer-token'
  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 3,
  }
  let bookingStatus = 'confirmed'

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl.split('?')[0] === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify([jazzEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (isExpandedMyBookingsUrl(requestUrl) && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: 73,
            event_id: 42,
            tickets: 2,
            total_price: '499.00',
            booked_at: '2026-12-11T10:00:00+00:00',
            status: bookingStatus,
          },
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/bookings/73/cancel' && method === 'POST') {
      bookingStatus = 'cancelled'
      return new Response(JSON.stringify({ id: 73, status: 'cancelled' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  const findCancelCalls = () =>
    fetchMock.mock.calls.filter(([url, options]) => {
      const requestUrl =
        typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
      return (
        requestUrl === '/api/bookings/73/cancel' &&
        (options?.method ?? 'GET').toUpperCase() === 'POST'
      )
    })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^upcoming events$/i })

    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))

    const bookingsHeading = await screen.findByRole('heading', { name: /my bookings/i })
    const bookingsRegion = bookingsHeading.closest<HTMLElement>('section, main')
    expect(bookingsRegion).not.toBeNull()
    if (!bookingsRegion) {
      throw new Error('Expected My Bookings heading to be inside a section or main container')
    }

    await within(bookingsRegion).findByText(/(?:^|\b|#)73\b/)

    fireEvent.click(within(bookingsRegion).getByRole('button', { name: /^cancel booking$/i }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /^keep booking$/i })).toBeTruthy()
    const confirmButton = within(dialog).getByRole('button', { name: /^confirm cancellation$/i })
    expect(confirmButton).toBeTruthy()
    expect(findCancelCalls()).toHaveLength(0)

    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(findCancelCalls()).toHaveLength(1)
    })

    const [, cancelOptions] = findCancelCalls()[0]
    expect(new Headers(cancelOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await waitFor(() => {
      expect(within(bookingsRegion).getAllByText(/\bcancelled\b/i).length).toBeGreaterThan(0)
    })
    expect(within(bookingsRegion).getByText(/(?:^|\b|#)73\b/)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: /^cancel booking$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^confirm cancellation$/i })).toBeNull()
    expect(findCancelCalls()).toHaveLength(1)
  } finally {
    fetchMock.mockRestore()
  }
})

function mockRoleSessionFetch(options: {
  accessToken: string
  email: string
  role: 'admin' | 'user'
  events: Array<{
    id: number
    event_code: string
    name: string
    venue: string
    category: string
    starts_at: string
    ticket_price: string
    seats_available: number
  }>
  createEventResponse?: {
    id: number
    event_code: string
  }
  bookings?: Array<{
    id: number
    event_id: number
    tickets: number
    total_price: string
    booked_at: string
    status: string
  }>
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const [requestPathname, rawQuery = ''] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: options.accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(
        JSON.stringify({ email: options.email, role: options.role }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (
      requestPathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify(options.events), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/events' && method === 'POST' && options.createEventResponse) {
      return new Response(JSON.stringify(options.createEventResponse), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (isExpandedMyBookingsUrl(requestUrl) && method === 'GET') {
      return new Response(JSON.stringify(options.bookings ?? []), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

function findRequestCalls(
  fetchMock: ReturnType<typeof mockRoleSessionFetch>,
  targetUrl: string,
  targetMethod: string,
) {
  return fetchMock.mock.calls.filter(([url, options]) => {
    const requestUrl =
      typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
    return (
      requestUrl === targetUrl &&
      (options?.method ?? 'GET').toUpperCase() === targetMethod.toUpperCase()
    )
  })
}

test('admin lands directly on Event management without Upcoming events or booking controls', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-bearer-token'
  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }

  const fetchMock = mockRoleSessionFetch({
    accessToken,
    email,
    role: 'admin',
    events: [jazzEvent],
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('heading', { name: /^event management$/i })).toBeTruthy()
    await screen.findByText('Hyderabad Jazz Night')

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/me', 'GET')).toHaveLength(1)
    })
    const [, profileOptions] = findRequestCalls(fetchMock, '/api/auth/me', 'GET')[0]
    expect(new Headers(profileOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    expect(screen.queryByRole('button', { name: /^admin portal$/i })).toBeNull()
    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^upcoming events$/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^upcoming events$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^my bookings$/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^my bookings$/i })).toBeNull()
    expect(screen.queryByLabelText(/^tickets$/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /^book$/i })).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

test('regular customer lands on Upcoming events and opens My Bookings without admin management controls', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-regular-user-bearer-token'
  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }

  const fetchMock = mockRoleSessionFetch({
    accessToken,
    email,
    role: 'user',
    events: [jazzEvent],
    bookings: [],
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^upcoming events$/i })
    await screen.findByText('Hyderabad Jazz Night')

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/me', 'GET')).toHaveLength(1)
    })
    const [, profileOptions] = findRequestCalls(fetchMock, '/api/auth/me', 'GET')[0]
    expect(new Headers(profileOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('button', { name: /^admin portal$/i })).toBeNull()
    expect(screen.queryByRole('heading', { name: /^event management$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^create event$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^edit$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^add seats$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^delete$/i })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await screen.findByRole('heading', { name: /my bookings/i })

    expect(screen.queryByRole('heading', { name: /^event management$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^create event$/i })).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

test('admin creates an upcoming event from the Admin Portal and sees confirmation', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-create-event-token'
  const futureDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
  const localDateTime = `${futureDate.getFullYear()}-${String(futureDate.getMonth() + 1).padStart(2, '0')}-${String(futureDate.getDate()).padStart(2, '0')}T19:30`
  const existingEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 5,
  }

  const fetchMock = mockRoleSessionFetch({
    accessToken,
    email,
    role: 'admin',
    events: [existingEvent],
    createEventResponse: {
      id: 99,
      event_code: 'EVT-INDIE-99',
    },
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^event management$/i })

    fireEvent.click(screen.getByRole('button', { name: /^create event$/i }))

    const eventCodeInput = await screen.findByLabelText(/^event code$/i)
    const createForm = eventCodeInput.closest('form')
    expect(createForm).not.toBeNull()
    if (!createForm) {
      throw new Error('Expected Create event fields to be inside a form')
    }
    const formScope = within(createForm)

    fireEvent.change(eventCodeInput, { target: { value: 'EVT-INDIE-99' } })
    fireEvent.change(formScope.getByLabelText(/^event name$/i), {
      target: { value: 'Deccan Indie Live' },
    })
    fireEvent.change(formScope.getByLabelText(/^venue$/i), {
      target: { value: 'Shilpakala Vedika' },
    })
    fireEvent.change(formScope.getByLabelText(/^category$/i), { target: { value: 'concert' } })
    fireEvent.change(formScope.getByLabelText(/^start date and time$/i), {
      target: { value: localDateTime },
    })
    fireEvent.change(formScope.getByLabelText(/^ticket price$/i), {
      target: { value: '499.50' },
    })
    fireEvent.change(formScope.getByLabelText(/^available seats$/i), { target: { value: '120' } })
    fireEvent.click(
      formScope.getByRole('button', { name: /^create event$|^save event$|^submit$/i }),
    )

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/events', 'POST')).toHaveLength(1)
    })

    const [, createOptions] = findRequestCalls(fetchMock, '/api/events', 'POST')[0]
    expect(new Headers(createOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(new Headers(createOptions?.headers).get('content-type')).toMatch(/application\/json/i)

    const rawBody = createOptions?.body
    expect(typeof rawBody).toBe('string')
    const parsedBody: {
      event_code?: unknown
      name?: unknown
      venue?: unknown
      category?: unknown
      starts_at?: unknown
      ticket_price?: unknown
      seats_available?: unknown
    } = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}')

    expect(parsedBody.event_code).toBe('EVT-INDIE-99')
    expect(parsedBody.name).toBe('Deccan Indie Live')
    expect(parsedBody.venue).toBe('Shilpakala Vedika')
    expect(parsedBody.category).toBe('concert')
    expect(typeof parsedBody.starts_at).toBe('string')
    expect(String(parsedBody.starts_at)).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/)
    expect(new Date(String(parsedBody.starts_at)).getTime()).toBe(
      new Date(localDateTime).getTime(),
    )
    expect(Number(parsedBody.ticket_price)).toBe(499.5)
    expect(typeof parsedBody.seats_available).toBe('number')
    expect(Number.isInteger(parsedBody.seats_available)).toBe(true)
    expect(parsedBody.seats_available).toBe(120)

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/created|event/i)
    expect(confirmation.textContent).toMatch(/EVT-INDIE-99|Deccan Indie Live/i)
  } finally {
    fetchMock.mockRestore()
  }
})

function expectStartDateDisplayed(container: HTMLElement, isoDateTime: string) {
  const parts = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).formatToParts(new Date(isoDateTime))

  const month = parts.find((part) => part.type === 'month')?.value
  const day = parts.find((part) => part.type === 'day')?.value
  const year = parts.find((part) => part.type === 'year')?.value

  expect(month).toBeTruthy()
  expect(day).toBeTruthy()
  expect(year).toBeTruthy()

  const text = container.textContent ?? ''
  expect(text).toContain(month!)
  expect(text).toMatch(new RegExp(`\\b${day!}\\b`))
  expect(text).toContain(year!)
}

test('admin views existing upcoming events and details inside the Admin Portal', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-list-events-token'
  const nextYear = new Date().getUTCFullYear() + 1

  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: `${nextYear}-06-15T14:00:00Z`,
    ticket_price: '249.50',
    seats_available: 17,
  }
  const techEvent = {
    id: 88,
    event_code: 'EVT-TECH-88',
    name: 'Tech Meetup',
    venue: 'Innovation Hub',
    category: 'conference',
    starts_at: `${nextYear}-08-22T15:00:00Z`,
    ticket_price: '99.00',
    seats_available: 85,
  }

  const fetchMock = mockRoleSessionFetch({
    accessToken,
    email,
    role: 'admin',
    events: [jazzEvent, techEvent],
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    const managementHeading = await screen.findByRole('heading', { name: /^event management$/i })
    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()

    const adminSection = managementHeading.closest<HTMLElement>('section, main')
    expect(adminSection).not.toBeNull()
    if (!adminSection) {
      throw new Error('Expected Event management heading to be inside a section or main container')
    }
    const adminScope = within(adminSection)

    const jazzName = await adminScope.findByText('Hyderabad Jazz Night')
    const techName = await adminScope.findByText('Tech Meetup')

    const jazzContainer = jazzName.closest<HTMLElement>('li, article, tr') ?? adminSection
    expect(within(jazzContainer).getByText(/EVT-HYD-42/)).toBeTruthy()
    expect(within(jazzContainer).getByText(/City Hall/)).toBeTruthy()
    expect(within(jazzContainer).getByText(/^(?:category:\s*)?music$/i)).toBeTruthy()
    expect(within(jazzContainer).getByText(/249\.50/)).toBeTruthy()
    expect(
      within(jazzContainer).getByText(/^(?:available seats:\s*)?17(?:\s+seats?(?:\s+available|\s+left)?)?$/i),
    ).toBeTruthy()
    expectStartDateDisplayed(jazzContainer, jazzEvent.starts_at)

    const techContainer = techName.closest<HTMLElement>('li, article, tr') ?? adminSection
    expect(within(techContainer).getByText(/EVT-TECH-88/)).toBeTruthy()
    expect(within(techContainer).getByText(/Innovation Hub/)).toBeTruthy()
    expect(within(techContainer).getByText(/^(?:category:\s*)?conference$/i)).toBeTruthy()
    expect(within(techContainer).getByText(/99\.00/)).toBeTruthy()
    expect(
      within(techContainer).getByText(/^(?:available seats:\s*)?85(?:\s+seats?(?:\s+available|\s+left)?)?$/i),
    ).toBeTruthy()
    expectStartDateDisplayed(techContainer, techEvent.starts_at)

    const eventsCalls = findRequestCalls(fetchMock, '/api/events?include_release=true', 'GET')
    expect(eventsCalls.length).toBeGreaterThanOrEqual(1)
    for (const [, eventsOptions] of eventsCalls) {
      expect(new Headers(eventsOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
    }
  } finally {
    fetchMock.mockRestore()
  }
})

test('admin edits an existing upcoming event from the Admin Portal and sees updated details', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-edit-event-token'
  const nextYear = new Date().getUTCFullYear() + 1

  let currentEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: `${nextYear}-06-15T14:00:00Z`,
    ticket_price: '249.50',
    seats_available: 17,
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const [requestPathname, rawQuery = ''] = requestUrl.split('?')
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestPathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([currentEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/events/42' && method === 'PUT') {
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as {
        event_code: string
        name: string
        venue: string
        category: string
        starts_at: string
        ticket_price: string | number
        seats_available: number
      }
      currentEvent = {
        ...currentEvent,
        event_code: parsed.event_code,
        name: parsed.name,
        venue: parsed.venue,
        category: parsed.category,
        starts_at: parsed.starts_at,
        ticket_price:
          typeof parsed.ticket_price === 'number'
            ? parsed.ticket_price.toFixed(2)
            : String(parsed.ticket_price),
        seats_available: parsed.seats_available,
      }
      return new Response(
        JSON.stringify({ id: currentEvent.id, event_code: currentEvent.event_code }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    const managementHeading = await screen.findByRole('heading', { name: /^event management$/i })
    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()

    const adminSection = managementHeading.closest<HTMLElement>('section, main')
    expect(adminSection).not.toBeNull()
    if (!adminSection) {
      throw new Error('Expected Event management heading to be inside a section or main container')
    }
    const adminScope = within(adminSection)

    const jazzName = await adminScope.findByText('Hyderabad Jazz Night')
    const jazzContainer = jazzName.closest<HTMLElement>('li, article, tr') ?? adminSection

    fireEvent.click(within(jazzContainer).getByRole('button', { name: /^edit$/i }))

    const saveButton = await adminScope.findByRole('button', { name: /^save changes$/i })
    const editForm = saveButton.closest('form')
    expect(editForm).not.toBeNull()
    if (!editForm) {
      throw new Error('Expected Edit event controls to be inside a form')
    }
    const formScope = within(editForm)

    const eventCodeInput = formScope.getByLabelText(/^event code$/i) as HTMLInputElement
    const eventNameInput = formScope.getByLabelText(/^event name$/i) as HTMLInputElement
    const venueInput = formScope.getByLabelText(/^venue$/i) as HTMLInputElement
    const categoryInput = formScope.getByLabelText(/^category$/i) as HTMLInputElement
    const startsAtInput = formScope.getByLabelText(/^start date and time$/i) as HTMLInputElement
    const ticketPriceInput = formScope.getByLabelText(/^ticket price$/i) as HTMLInputElement
    const seatsAvailableInput = formScope.getByLabelText(/^available seats$/i) as HTMLInputElement

    expect(eventCodeInput.value).toBe('EVT-HYD-42')
    expect(eventNameInput.value).toBe('Hyderabad Jazz Night')
    expect(venueInput.value).toBe('City Hall')
    expect(categoryInput.value).toBe('music')
    expect(startsAtInput.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)
    expect(new Date(startsAtInput.value).getTime()).toBe(new Date(currentEvent.starts_at).getTime())
    expect(Number(ticketPriceInput.value)).toBe(249.5)
    expect(seatsAvailableInput.value).toBe('17')

    fireEvent.change(venueInput, { target: { value: 'Shilpakala Vedika' } })
    fireEvent.change(ticketPriceInput, { target: { value: '199.75' } })
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/events/42', 'PUT')).toHaveLength(1)
    })

    const [, updateOptions] = findRequestCalls(fetchMock, '/api/events/42', 'PUT')[0]
    expect(new Headers(updateOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(new Headers(updateOptions?.headers).get('content-type')).toMatch(/application\/json/i)

    const rawBody = updateOptions?.body
    expect(typeof rawBody).toBe('string')
    const parsedBody: {
      event_code?: unknown
      name?: unknown
      venue?: unknown
      category?: unknown
      starts_at?: unknown
      ticket_price?: unknown
      seats_available?: unknown
    } = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}')

    expect(parsedBody.event_code).toBe('EVT-HYD-42')
    expect(parsedBody.name).toBe('Hyderabad Jazz Night')
    expect(parsedBody.venue).toBe('Shilpakala Vedika')
    expect(parsedBody.category).toBe('music')
    expect(typeof parsedBody.starts_at).toBe('string')
    expect(String(parsedBody.starts_at)).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/)
    expect(new Date(String(parsedBody.starts_at)).getTime()).toBe(
      new Date(`${nextYear}-06-15T14:00:00Z`).getTime(),
    )
    expect(Number(parsedBody.ticket_price)).toBe(199.75)
    expect(typeof parsedBody.seats_available).toBe('number')
    expect(Number.isInteger(parsedBody.seats_available)).toBe(true)
    expect(parsedBody.seats_available).toBe(17)

    await adminScope.findByText(/Shilpakala Vedika/)
    await waitFor(() => {
      expect(adminScope.queryByText(/City Hall/)).toBeNull()
    })

    const updatedName = adminScope.getByText('Hyderabad Jazz Night')
    const updatedContainer = updatedName.closest<HTMLElement>('li, article, tr') ?? adminSection
    expect(within(updatedContainer).getByText(/EVT-HYD-42/)).toBeTruthy()
    expect(within(updatedContainer).getByText(/Shilpakala Vedika/)).toBeTruthy()
    expect(within(updatedContainer).getByText(/199\.75/)).toBeTruthy()
    expect(
      within(updatedContainer).getByText(/^(?:available seats:\s*)?17(?:\s+seats?(?:\s+available|\s+left)?)?$/i),
    ).toBeTruthy()

    const confirmation = await adminScope.findByRole('status')
    expect(confirmation.textContent).toMatch(/updated|saved|event/i)
    expect(confirmation.textContent).toMatch(/EVT-HYD-42|Hyderabad Jazz Night/i)
  } finally {
    fetchMock.mockRestore()
  }
})

test('admin adds seats to an existing upcoming event from the Admin Portal and sees updated seat count', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-add-seats-token'
  const nextYear = new Date().getUTCFullYear() + 1

  let currentEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: `${nextYear}-06-18T14:00:00Z`,
    ticket_price: '249.50',
    seats_available: 10,
  }

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestUrl.split('?')[0] === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(requestUrl.split('?')[1] ?? '').get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([currentEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/events/42/add-seats' && method === 'POST') {
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as { seats?: unknown }
      const addedSeats = typeof parsed.seats === 'number' ? parsed.seats : 0
      currentEvent = {
        ...currentEvent,
        seats_available: currentEvent.seats_available + addedSeats,
      }
      return new Response(
        JSON.stringify({
          id: currentEvent.id,
          seats_available: currentEvent.seats_available,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    const managementHeading = await screen.findByRole('heading', { name: /^event management$/i })
    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()

    const adminSection = managementHeading.closest<HTMLElement>('section, main')
    expect(adminSection).not.toBeNull()
    if (!adminSection) {
      throw new Error('Expected Event management heading to be inside a section or main container')
    }
    const adminScope = within(adminSection)

    const jazzName = await adminScope.findByText('Hyderabad Jazz Night')
    const jazzContainer = jazzName.closest<HTMLElement>('li, article, tr') ?? adminSection
    expect(
      within(jazzContainer).getByText(/^(?:available seats:\s*)?10(?:\s+seats?(?:\s+available|\s+left)?)?$/i),
    ).toBeTruthy()

    fireEvent.click(within(jazzContainer).getByRole('button', { name: /^add seats$/i }))

    const additionalSeatsInput = await screen.findByLabelText(/^additional seats$/i)
    const addSeatsForm = additionalSeatsInput.closest('form')
    expect(addSeatsForm).not.toBeNull()
    if (!addSeatsForm) {
      throw new Error('Expected Additional seats field to be inside a form')
    }
    const formScope = within(addSeatsForm)

    fireEvent.change(additionalSeatsInput, { target: { value: '5' } })
    fireEvent.click(
      formScope.getByRole('button', {
        name: /^(?:add seats|confirm|save(?: seats)?|submit)$/i,
      }),
    )

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/events/42/add-seats', 'POST')).toHaveLength(1)
    })

    const [, addSeatsOptions] = findRequestCalls(fetchMock, '/api/events/42/add-seats', 'POST')[0]
    expect(new Headers(addSeatsOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
    expect(new Headers(addSeatsOptions?.headers).get('content-type')).toMatch(/application\/json/i)

    const rawBody = addSeatsOptions?.body
    expect(typeof rawBody).toBe('string')
    const parsedBody: { seats?: unknown } = JSON.parse(typeof rawBody === 'string' ? rawBody : '{}')
    expect(typeof parsedBody.seats).toBe('number')
    expect(Number.isInteger(parsedBody.seats)).toBe(true)
    expect(parsedBody).toEqual({ seats: 5 })

    await waitFor(() => {
      const updatedName = adminScope.getByText('Hyderabad Jazz Night')
      const updatedContainer = updatedName.closest<HTMLElement>('li, article, tr') ?? adminSection
      expect(
        within(updatedContainer).getByText(
          /^(?:available seats:\s*)?15(?:\s+seats?(?:\s+available|\s+left)?)?$/i,
        ),
      ).toBeTruthy()
      expect(
        within(updatedContainer).queryByText(
          /^(?:available seats:\s*)?10(?:\s+seats?(?:\s+available|\s+left)?)?$/i,
        ),
      ).toBeNull()
    })

    const confirmation = await adminScope.findByRole('status')
    expect(confirmation.textContent).toMatch(/added|seats|updated/i)
    expect(confirmation.textContent).toMatch(/15|5/)
  } finally {
    fetchMock.mockRestore()
  }
})

test('admin deletes an existing upcoming event from the Admin Portal after confirmation dialog', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-delete-event-token'
  const nextYear = new Date().getUTCFullYear() + 1

  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: `${nextYear}-06-18T14:00:00Z`,
    ticket_price: '249.50',
    seats_available: 10,
  }
  const techEvent = {
    id: 88,
    event_code: 'EVT-TECH-88',
    name: 'Tech Meetup',
    venue: 'Innovation Hub',
    category: 'conference',
    starts_at: `${nextYear}-08-22T15:00:00Z`,
    ticket_price: '99.00',
    seats_available: 85,
  }
  let currentEvents = [jazzEvent, techEvent]

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestUrl.split('?')[0] === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(requestUrl.split('?')[1] ?? '').get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify(currentEvents), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/events/42' && method === 'DELETE') {
      currentEvents = currentEvents.filter((event) => event.id !== 42)
      return new Response(null, { status: 204 })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    const managementHeading = await screen.findByRole('heading', { name: /^event management$/i })
    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()

    const adminSection = managementHeading.closest<HTMLElement>('section, main')
    expect(adminSection).not.toBeNull()
    if (!adminSection) {
      throw new Error('Expected Event management heading to be inside a section or main container')
    }
    const adminScope = within(adminSection)

    const jazzName = await adminScope.findByText('Hyderabad Jazz Night')
    await adminScope.findByText('Tech Meetup')
    const jazzContainer = jazzName.closest<HTMLElement>('li, article, tr') ?? adminSection

    fireEvent.click(within(jazzContainer).getByRole('button', { name: /^delete$/i }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toMatch(/Hyderabad Jazz Night/)
    expect(within(dialog).getByRole('button', { name: /^cancel$/i })).toBeTruthy()
    const confirmButton = within(dialog).getByRole('button', { name: /^confirm deletion$/i })
    expect(confirmButton).toBeTruthy()
    expect(findRequestCalls(fetchMock, '/api/events/42', 'DELETE')).toHaveLength(0)

    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/events/42', 'DELETE')).toHaveLength(1)
    })

    const [, deleteOptions] = findRequestCalls(fetchMock, '/api/events/42', 'DELETE')[0]
    expect(new Headers(deleteOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    const remainingTechName = await adminScope.findByText('Tech Meetup')
    const eventListContainer = remainingTechName.closest<HTMLElement>('ul, ol, tbody')
    expect(eventListContainer).not.toBeNull()
    if (!eventListContainer) {
      throw new Error('Expected Tech Meetup to remain inside an event list container')
    }

    await waitFor(() => {
      expect(within(eventListContainer).queryByText('Hyderabad Jazz Night')).toBeNull()
      expect(within(eventListContainer).queryByText('EVT-HYD-42')).toBeNull()
    })
    expect(within(eventListContainer).getByText('Tech Meetup')).toBeTruthy()
    expect(within(eventListContainer).getByText('EVT-TECH-88')).toBeTruthy()

    const confirmation = await adminScope.findByRole('status')
    expect(confirmation.textContent).toMatch(/deleted|removed|event/i)
    expect(confirmation.textContent).toMatch(/EVT-HYD-42|Hyderabad Jazz Night/i)
  } finally {
    fetchMock.mockRestore()
  }
})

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

test('neither dashboard renders while GET /api/auth/me is still pending', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-delayed-profile-token'
  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 10,
  }

  const deferredProfile = createDeferred<Response>()

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return deferredProfile.promise
    }

    if (
      requestUrl.split('?')[0] === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(requestUrl.split('?')[1] ?? '').get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([jazzEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/me', 'GET')).toHaveLength(1)
    })

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()
    expect(screen.queryByRole('heading', { name: /^event management$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^my bookings$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^upcoming events$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^create event$/i })).toBeNull()
    expect(screen.queryByLabelText(/^tickets$/i)).toBeNull()

    deferredProfile.resolve(
      new Response(JSON.stringify({ email, role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    expect(await screen.findByRole('heading', { name: /^event management$/i })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()
  } finally {
    deferredProfile.resolve(
      new Response(JSON.stringify({ detail: 'Cancelled' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    fetchMock.mockRestore()
  }
})

test('admin opens All Bookings and views read-only customer booking records with bearer token', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-all-bookings-token'
  const nextYear = new Date().getUTCFullYear() + 1

  const jazzEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: 'City Hall',
    category: 'music',
    starts_at: `${nextYear}-06-18T14:00:00+00:00`,
    ticket_price: '249.50',
    seats_available: 10,
  }

  const adminBookings = [
    {
      id: 901,
      customer_email: 'priya@example.com',
      event_id: 42,
      event_code: 'EVT-HYD-42',
      event_name: 'Hyderabad Jazz Night',
      venue: 'City Hall',
      starts_at: `${nextYear}-06-18T14:00:00+00:00`,
      tickets: 3,
      total_price: '748.50',
      booked_at: '2026-12-11T10:00:00+00:00',
      status: 'cancelled',
    },
    {
      id: 804,
      customer_email: 'rahul@example.com',
      event_id: 88,
      event_code: 'EVT-TECH-88',
      event_name: 'Tech Meetup',
      venue: 'Innovation Hub',
      starts_at: `${nextYear}-08-22T15:00:00+00:00`,
      tickets: 2,
      total_price: '198.00',
      booked_at: '2026-12-09T09:30:00+00:00',
      status: 'confirmed',
    },
  ]

  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()

    if (requestUrl === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (requestUrl === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email, role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      requestUrl.split('?')[0] === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(requestUrl.split('?')[1] ?? '').get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify([jazzEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/admin/bookings' && method === 'GET') {
      return new Response(JSON.stringify(adminBookings), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^event management$/i })

    fireEvent.click(screen.getByRole('button', { name: /^all bookings$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/admin/bookings', 'GET')).toHaveLength(1)
    })

    const [, adminBookingsOptions] = findRequestCalls(fetchMock, '/api/admin/bookings', 'GET')[0]
    expect(new Headers(adminBookingsOptions?.headers).get('authorization')).toBe(
      `Bearer ${accessToken}`,
    )

    const bookingsHeading = await screen.findByRole('heading', { name: /all bookings/i })
    const bookingsRegion = bookingsHeading.closest<HTMLElement>('section, main')
    expect(bookingsRegion).not.toBeNull()
    if (!bookingsRegion) {
      throw new Error('Expected All Bookings heading to be inside a section or main container')
    }
    const bookingsScope = within(bookingsRegion)

    const firstBookingId = await bookingsScope.findByText(/(?:^|\b|#)901\b/)
    const firstRecordContainer =
      firstBookingId.closest<HTMLElement>('li, article, tr') ?? bookingsRegion
    expect(within(firstRecordContainer).getByText('priya@example.com')).toBeTruthy()
    expect(within(firstRecordContainer).getByText('Hyderabad Jazz Night')).toBeTruthy()
    expect(within(firstRecordContainer).getByText(/EVT-HYD-42/)).toBeTruthy()
    expect(within(firstRecordContainer).getByText(/City Hall/)).toBeTruthy()
    expectStartDateDisplayed(firstRecordContainer, adminBookings[0].starts_at)
    expect(
      within(firstRecordContainer).getByText(/^(?:tickets:\s*)?3(?:\s+tickets?)?$/i),
    ).toBeTruthy()
    expect(within(firstRecordContainer).getByText(/748\.50/)).toBeTruthy()
    expectStartDateDisplayed(firstRecordContainer, adminBookings[0].booked_at)
    expect(within(firstRecordContainer).getAllByText(/\bcancelled\b/i).length).toBeGreaterThan(0)

    const secondBookingId = await bookingsScope.findByText(/(?:^|\b|#)804\b/)
    const secondRecordContainer =
      secondBookingId.closest<HTMLElement>('li, article, tr') ?? bookingsRegion
    expect(within(secondRecordContainer).getByText('rahul@example.com')).toBeTruthy()
    expect(within(secondRecordContainer).getByText('Tech Meetup')).toBeTruthy()
    expect(within(secondRecordContainer).getByText(/EVT-TECH-88/)).toBeTruthy()
    expect(within(secondRecordContainer).getByText(/Innovation Hub/)).toBeTruthy()
    expectStartDateDisplayed(secondRecordContainer, adminBookings[1].starts_at)
    expect(
      within(secondRecordContainer).getByText(/^(?:tickets:\s*)?2(?:\s+tickets?)?$/i),
    ).toBeTruthy()
    expect(within(secondRecordContainer).getByText(/198\.00/)).toBeTruthy()
    expectStartDateDisplayed(secondRecordContainer, adminBookings[1].booked_at)
    expect(within(secondRecordContainer).getAllByText(/\bconfirmed\b/i).length).toBeGreaterThan(0)

    expect(screen.queryByRole('button', { name: /^cancel booking$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^confirm cancellation$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^keep booking$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^my bookings$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^book$/i })).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})
