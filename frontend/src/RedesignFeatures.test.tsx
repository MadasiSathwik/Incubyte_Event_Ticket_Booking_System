import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { resolveEventArtwork } from './eventArtwork'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface AdminEventFixture {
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

function makeAdminFixtures(): AdminEventFixture[] {
  return [
    {
      id: 201,
      event_code: 'DEMO-DECCAN-INDIE',
      name: 'Deccan Indie Nights',
      venue: 'Shilpakala Vedika, Hyderabad',
      category: 'concert',
      starts_at: '2035-11-14T13:30:00+00:00',
      ticket_price: '799.00',
      seats_available: 12,
      booking_opens_at: null,
      release_status: 'released',
    },
    {
      id: 202,
      event_code: 'DEMO-NEON-BEATS',
      name: 'Neon Beats Festival',
      venue: 'HITEX Exhibition Grounds, Hyderabad',
      category: 'concert',
      starts_at: '2035-11-28T14:30:00+00:00',
      ticket_price: '1299.00',
      seats_available: 25,
      booking_opens_at: '2035-11-20T09:00:00+00:00',
      release_status: 'scheduled',
    },
    {
      id: 203,
      event_code: 'DEMO-CLOUD-ENGINEERING',
      name: 'Cloud Engineering Conference',
      venue: 'Financial District Forum, Hyderabad',
      category: 'tech',
      starts_at: '2035-11-30T04:30:00+00:00',
      ticket_price: '1799.00',
      seats_available: 0,
      booking_opens_at: null,
      release_status: 'released',
    },
    {
      id: 204,
      event_code: 'DEMO-HYD-CRICKET',
      name: 'Hyderabad Premier Cricket Night',
      venue: 'Rajiv Gandhi International Stadium, Uppal',
      category: 'sports',
      starts_at: '2035-11-27T13:30:00+00:00',
      ticket_price: '1199.00',
      seats_available: 18,
      booking_opens_at: null,
      release_status: 'released',
    },
  ]
}

test('admin dashboard displays operational summary cards from loaded events and updates counts live on seat addition', async () => {
  const events = makeAdminFixtures().map((event) => ({ ...event }))

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: 'admin-summary-token', token_type: 'bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: 'ops@example.com', role: 'admin' }), {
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

    const addSeatsMatch = /^\/api\/events\/(\d+)\/add-seats$/.exec(pathname)
    if (addSeatsMatch && method === 'POST') {
      const eventId = Number(addSeatsMatch[1])
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as { seats?: unknown }
      const added = typeof parsed.seats === 'number' ? parsed.seats : 0
      const target = events.find((item) => item.id === eventId)
      if (!target) {
        return new Response(JSON.stringify({ detail: 'Event not found' }), { status: 404 })
      }
      target.seats_available += added
      return new Response(
        JSON.stringify({ id: target.id, seats_available: target.seats_available }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    return new Response(JSON.stringify({ detail: `Unhandled ${method} ${requestUrl}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ops@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'ops-secret' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  await screen.findByRole('heading', { name: /cloud engineering conference/i })

  const summaryRegion = screen.getByRole('region', { name: /loaded schedule summary/i })
  expect(summaryRegion).toBeTruthy()
  expect(summaryRegion.textContent).not.toMatch(/revenue|profit|growth|attendance/i)

  const summaryText = summaryRegion.textContent ?? ''
  expect(summaryText).toMatch(/upcoming events/i)
  expect(summaryText).toMatch(/available seats/i)
  expect(summaryText).toMatch(/scheduled releases/i)
  expect(summaryText).toMatch(/sold-out events/i)
  expect(summaryText).toMatch(/loaded/i)

  const upcomingCard = within(summaryRegion)
    .getByText(/^upcoming events$/i)
    .closest<HTMLElement>('article, div, li')
  const seatsCard = within(summaryRegion)
    .getByText(/^available seats$/i)
    .closest<HTMLElement>('article, div, li')
  const scheduledCard = within(summaryRegion)
    .getByText(/^scheduled releases$/i)
    .closest<HTMLElement>('article, div, li')
  const soldOutCard = within(summaryRegion)
    .getByText(/^sold-out events$/i)
    .closest<HTMLElement>('article, div, li')

  expect(within(upcomingCard!).getByText(/^4$/)).toBeTruthy()
  expect(within(seatsCard!).getByText(/^55$/)).toBeTruthy()
  expect(within(scheduledCard!).getByText(/^1$/)).toBeTruthy()
  expect(within(soldOutCard!).getByText(/^1$/)).toBeTruthy()

  // Increase inventory on sold-out Cloud Engineering Conference by 10 seats
  const cloudCard = screen
    .getByRole('heading', { name: /cloud engineering conference/i })
    .closest<HTMLElement>('li, article')
  expect(cloudCard).not.toBeNull()
  fireEvent.click(within(cloudCard!).getByRole('button', { name: /^add seats$/i }))

  const additionalInput = await screen.findByLabelText(/^additional seats$/i)
  fireEvent.change(additionalInput, { target: { value: '10' } })
  const addForm = additionalInput.closest('form')
  expect(addForm).not.toBeNull()
  fireEvent.click(within(addForm!).getByRole('button', { name: /^add seats$/i }))

  await waitFor(() => {
    expect(within(seatsCard!).getByText(/^65$/)).toBeTruthy()
  })
  expect(within(soldOutCard!).getByText(/^0$/)).toBeTruthy()
})

test('admin event cards render distinct category event artwork thumbnails matching event identities', async () => {
  const events: AdminEventFixture[] = [
    makeAdminFixtures()[3],
    {
      id: 205,
      event_code: 'DEMO-BADMINTON-FINALS',
      name: 'Championship Badminton Finals',
      venue: 'Gachibowli Indoor Stadium, Hyderabad',
      category: 'sports',
      starts_at: '2035-12-04T11:30:00+00:00',
      ticket_price: '599.00',
      seats_available: 160,
      booking_opens_at: null,
      release_status: 'released',
    },
  ]

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: 'admin-artwork-token', token_type: 'bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: 'ops@example.com', role: 'admin' }), {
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

    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
  })

  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ops@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'ops-secret' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  const cricketCard = (
    await screen.findByRole('heading', { name: /hyderabad premier cricket night/i })
  ).closest<HTMLElement>('li, article')
  const badmintonCard = screen
    .getByRole('heading', { name: /championship badminton finals/i })
    .closest<HTMLElement>('li, article')

  expect(cricketCard).not.toBeNull()
  expect(badmintonCard).not.toBeNull()

  const cricketThumb = within(cricketCard!).getByRole('presentation').getAttribute('src')
  const badmintonThumb = within(badmintonCard!).getByRole('presentation').getAttribute('src')

  expect(cricketThumb).toBe(
    resolveEventArtwork('sports', {
      eventCode: 'DEMO-HYD-CRICKET',
      eventName: 'Hyderabad Premier Cricket Night',
      eventId: 204,
    }),
  )
  expect(badmintonThumb).toBe(
    resolveEventArtwork('sports', {
      eventCode: 'DEMO-BADMINTON-FINALS',
      eventName: 'Championship Badminton Finals',
      eventId: 205,
    }),
  )
  expect(cricketThumb).not.toBe(badmintonThumb)
})

test('admin sidebar navigation switches active state cleanly without duplicating navigation landmarks', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: 'admin-nav-token', token_type: 'bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: 'ops@example.com', role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/admin/bookings' && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: 912,
            customer_email: 'priya.sharma@example.com',
            event_id: 201,
            event_code: 'DEMO-DECCAN-INDIE',
            event_name: 'Deccan Indie Nights',
            venue: 'Shilpakala Vedika, Hyderabad',
            starts_at: '2035-11-14T13:30:00+00:00',
            tickets: 2,
            total_price: '1598.00',
            booked_at: '2026-12-10T10:00:00+00:00',
            status: 'confirmed',
          },
        ]),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
  })

  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'ops@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'ops-secret' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  await screen.findByRole('heading', { name: /^event management$/i })

  const navLandmarks = screen.getAllByRole('navigation', { name: /account navigation/i })
  expect(navLandmarks).toHaveLength(1)

  const sidebarHeading = screen.getByRole('heading', { level: 1, name: /^event ticket booking$/i })
  expect(sidebarHeading.className).not.toContain('truncate')
  const adminShell = sidebarHeading.closest('aside')?.parentElement
  expect(adminShell?.className).toContain('overflow-x-clip')
  expect(adminShell?.className).not.toContain('overflow-x-hidden')

  const eventsBtn = within(navLandmarks[0]).getByRole('button', { name: /^event management$/i })
  const bookingsBtn = within(navLandmarks[0]).getByRole('button', { name: /^all bookings$/i })

  expect(eventsBtn.getAttribute('aria-pressed')).toBe('true')
  expect(bookingsBtn.getAttribute('aria-pressed')).toBe('false')

  fireEvent.click(bookingsBtn)

  await screen.findByRole('heading', { name: /^all bookings$/i })
  expect(eventsBtn.getAttribute('aria-pressed')).toBe('false')
  expect(bookingsBtn.getAttribute('aria-pressed')).toBe('true')

  const customerEmailCell = await screen.findByText('priya.sharma@example.com')
  expect(customerEmailCell.className).not.toContain('break-all')
})

test('wallet card labels stored amount as Booking total rather than Total paid', async () => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: 'customer-wallet-copy-token', token_type: 'bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: 'fan@example.com', role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/bookings/me' && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: 77,
            event_id: 201,
            event_code: 'DEMO-DECCAN-INDIE',
            event_name: 'Deccan Indie Nights',
            category: 'concert',
            venue: 'Shilpakala Vedika, Hyderabad',
            starts_at: '2035-11-14T13:30:00+00:00',
            tickets: 2,
            total_price: '1598.00',
            booked_at: '2026-12-10T10:00:00+00:00',
            status: 'confirmed',
            can_cancel: true,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
  })

  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'fan@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  await screen.findByRole('heading', { name: /^upcoming events$/i })
  const bannerHeader = screen.getByRole('banner')
  expect(bannerHeader.className).toContain('sticky')
  expect(bannerHeader.parentElement?.className).toContain('overflow-x-clip')
  expect(bannerHeader.parentElement?.className).not.toContain('overflow-x-hidden')

  fireEvent.click(within(bannerHeader).getByRole('button', { name: /^my bookings$/i }))

  const cardHeading = await screen.findByRole('heading', { name: /deccan indie nights/i })
  const ticketCard = cardHeading.closest('article')
  expect(ticketCard).not.toBeNull()

  expect(within(ticketCard!).getByText(/^booking total$/i)).toBeTruthy()
  expect(within(ticketCard!).queryByText(/total paid/i)).toBeNull()
  expect(within(ticketCard!).getByText(/₹1,598\.00/)).toBeTruthy()
})
