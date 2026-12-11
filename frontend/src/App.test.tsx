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

    if (requestUrl === '/api/events' && method === 'GET') {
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

    const eventsCall = fetchMock.mock.calls.find(
      ([url, options]) =>
        url === '/api/events' && (options?.method ?? 'GET').toUpperCase() === 'GET',
    )
    expect(eventsCall).toBeDefined()
    if (!eventsCall) {
      throw new Error('Expected GET /api/events to be called')
    }
    expect(new Headers(eventsCall[1]?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)
  } finally {
    fetchMock.mockRestore()
  }
})
