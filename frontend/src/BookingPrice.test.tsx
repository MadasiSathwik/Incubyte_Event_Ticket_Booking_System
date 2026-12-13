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

function mockRepricedEventFetch(options: {
  accessToken: string
  email: string
  venue?: string
  startsAt?: string
}) {
  let currentEvent = {
    id: 42,
    event_code: 'EVT-HYD-42',
    name: 'Hyderabad Jazz Night',
    venue: options.venue ?? 'City Hall',
    category: 'music',
    starts_at: options.startsAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '249.50',
    seats_available: 10,
  }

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
      return new Response(JSON.stringify({ email: options.email, role: 'user' }), {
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

    if (requestUrl === '/api/events/42/book' && method === 'POST') {
      const parsedBody =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

      if (parsedBody.expected_ticket_price === '399.00') {
        const bookedTickets = typeof parsedBody.tickets === 'number' ? parsedBody.tickets : 2
        currentEvent = {
          ...currentEvent,
          seats_available: Math.max(0, currentEvent.seats_available - bookedTickets),
        }
        return new Response(JSON.stringify({ id: 73 }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      currentEvent = {
        ...currentEvent,
        ticket_price: '399.00',
      }
      return new Response(JSON.stringify({ detail: 'Ticket price has changed' }), {
        status: 409,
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
  fetchMock: ReturnType<typeof mockRepricedEventFetch>,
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

async function findJazzEventCard() {
  const heading = await screen.findByRole('heading', { name: 'Hyderabad Jazz Night' })
  const card = heading.closest<HTMLElement>('li, article')
  expect(card).not.toBeNull()
  if (!card) {
    throw new Error('Expected Hyderabad Jazz Night heading inside an event card')
  }
  return card
}

async function openPriceChangeConfirmationDialog(options: {
  accessToken: string
  email: string
  password: string
  expectedVenue: string
  expectedStartsAt: string
  fetchMock: ReturnType<typeof mockRepricedEventFetch>
}) {
  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: options.email } })
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: options.password } })
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

  const initialCard = await findJazzEventCard()
  expect(within(initialCard).getByText('249.50')).toBeTruthy()
  expect(within(initialCard).queryByLabelText(/^tickets$/i)).toBeNull()

  fireEvent.click(within(initialCard).getByRole('button', { name: /^book now$/i }))

  const bookingDrawer = await screen.findByRole('dialog')
  fireEvent.change(within(bookingDrawer).getByLabelText(/^tickets$/i), { target: { value: '2' } })
  fireEvent.click(within(bookingDrawer).getByRole('button', { name: /^book$/i }))

  const findBookCalls = () =>
    findRequestCalls(options.fetchMock, '/api/events/42/book', 'POST')

  await waitFor(() => {
    expect(findBookCalls()).toHaveLength(1)
  })

  const [, firstBookOptions] = findBookCalls()[0]
  expect(new Headers(firstBookOptions?.headers).get('authorization')).toBe(
    `Bearer ${options.accessToken}`,
  )
  expect(new Headers(firstBookOptions?.headers).get('content-type')).toMatch(/application\/json/i)

  const firstBody = firstBookOptions?.body
  expect(typeof firstBody).toBe('string')
  expect(JSON.parse(typeof firstBody === 'string' ? firstBody : '')).toEqual({
    tickets: 2,
    expected_ticket_price: '249.50',
    expected_venue: options.expectedVenue,
    expected_starts_at: options.expectedStartsAt,
  })

  const dialog = await screen.findByRole('dialog', { name: /ticket price changed/i })
  expect(dialog.textContent).toMatch(/249\.50/)
  expect(dialog.textContent).toMatch(/399\.00/)
  expect(dialog.textContent).toMatch(/798\.00/)
  expect(findBookCalls()).toHaveLength(1)

  const refreshedCard = await findJazzEventCard()
  await waitFor(() => {
    expect(within(refreshedCard).getByText('399.00')).toBeTruthy()
  })

  return { dialog, findBookCalls }
}

test('shows price-change confirmation dialog on 409 conflict and submits updated expected_ticket_price on confirm', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-price-confirm-token'
  const expectedVenue = 'City Hall'
  const expectedStartsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  const fetchMock = mockRepricedEventFetch({
    accessToken,
    email,
    venue: expectedVenue,
    startsAt: expectedStartsAt,
  })

  try {
    const { dialog, findBookCalls } = await openPriceChangeConfirmationDialog({
      accessToken,
      email,
      password,
      expectedVenue,
      expectedStartsAt,
      fetchMock,
    })

    expect(within(dialog).getByRole('button', { name: /cancel/i })).toBeTruthy()
    const confirmButton = within(dialog).getByRole('button', { name: /confirm/i })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(findBookCalls()).toHaveLength(2)
    })

    const [, secondBookOptions] = findBookCalls()[1]
    expect(new Headers(secondBookOptions?.headers).get('authorization')).toBe(
      `Bearer ${accessToken}`,
    )
    expect(new Headers(secondBookOptions?.headers).get('content-type')).toMatch(
      /application\/json/i,
    )

    const secondBody = secondBookOptions?.body
    expect(typeof secondBody).toBe('string')
    expect(JSON.parse(typeof secondBody === 'string' ? secondBody : '')).toEqual({
      tickets: 2,
      expected_ticket_price: '399.00',
      expected_venue: expectedVenue,
      expected_starts_at: expectedStartsAt,
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/book|confirm/i)
    expect(confirmation.textContent).toMatch(/\b73\b/)
    expect(findBookCalls()).toHaveLength(2)
  } finally {
    fetchMock.mockRestore()
  }
})

test('cancelling price-change confirmation dialog sends no additional booking request', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-price-cancel-token'
  const expectedVenue = 'City Hall'
  const expectedStartsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()

  const fetchMock = mockRepricedEventFetch({
    accessToken,
    email,
    venue: expectedVenue,
    startsAt: expectedStartsAt,
  })

  try {
    const { dialog, findBookCalls } = await openPriceChangeConfirmationDialog({
      accessToken,
      email,
      password,
      expectedVenue,
      expectedStartsAt,
      fetchMock,
    })

    expect(within(dialog).getByRole('button', { name: /confirm/i })).toBeTruthy()
    const cancelButton = within(dialog).getByRole('button', { name: /cancel/i })
    fireEvent.click(cancelButton)

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    expect(findBookCalls()).toHaveLength(1)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByText(/\b73\b/)).toBeNull()

    const updatedCard = await findJazzEventCard()
    expect(within(updatedCard).getByText('399.00')).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

