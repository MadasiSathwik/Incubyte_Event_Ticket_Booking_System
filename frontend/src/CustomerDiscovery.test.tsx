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

function makeUpcomingEventsFixture(): MockEventRecord[] {
  return [
    {
      id: 42,
      event_code: 'EVT-HYD-42',
      name: 'Hyderabad Jazz Night',
      venue: 'City Hall',
      category: 'music',
      starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '249.50',
      seats_available: 6,
    },
    {
      id: 88,
      event_code: 'EVT-TECH-88',
      name: 'Tech Meetup',
      venue: 'Innovation Hub',
      category: 'tech',
      starts_at: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '150.00',
      seats_available: 12,
    },
    {
      id: 95,
      event_code: 'EVT-ART-95',
      name: 'Acoustic Vinyl Evening',
      venue: 'Gallery Studio',
      category: 'artisan',
      starts_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_price: '320.00',
      seats_available: 8,
    },
  ]
}

function mockCustomerDiscoveryFetch(options: {
  accessToken: string
  email: string
  events: MockEventRecord[]
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname, rawQuery = ''] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: options.accessToken, token_type: 'bearer' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: options.email, role: 'user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (
      pathname === '/api/events' &&
      method === 'GET' &&
      new URLSearchParams(rawQuery).get('include_release') === 'true'
    ) {
      return new Response(JSON.stringify(options.events), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events/search' && method === 'GET') {
      const params = new URLSearchParams(rawQuery)
      const nameFilter = (params.get('name') ?? '').trim().toLowerCase()
      const venueFilter = (params.get('venue') ?? '').trim().toLowerCase()
      const categoryFilter = (params.get('category') ?? '').trim().toLowerCase()
      const filtered = options.events.filter((event) => {
        if (nameFilter && !event.name.toLowerCase().includes(nameFilter)) {
          return false
        }
        if (venueFilter && !event.venue.toLowerCase().includes(venueFilter)) {
          return false
        }
        if (categoryFilter && event.category.toLowerCase() !== categoryFilter) {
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
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events/42/book' && method === 'POST') {
      return new Response(JSON.stringify({ id: 501 }), {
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

function findRequestCalls(
  fetchMock: ReturnType<typeof mockCustomerDiscoveryFetch>,
  pathnameTarget: string,
  methodTarget: string,
) {
  return fetchMock.mock.calls.filter(([url, options]) => {
    const requestUrl =
      typeof url === 'string' ? url : url instanceof URL ? url.pathname + url.search : url.url
    return (
      requestUrl.split('?')[0] === pathnameTarget &&
      (options?.method ?? 'GET').toUpperCase() === methodTarget.toUpperCase()
    )
  })
}

async function signInAsCustomer(email: string, password: string) {
  render(<App />)
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }))
  await screen.findByRole('heading', { name: /^upcoming events$/i })
}

test('customer navigation shows Explore events, My Bookings, accessible avatar account menu, and responsive mobile menu', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-nav-token'
  const fetchMock = mockCustomerDiscoveryFetch({
    accessToken,
    email,
    events: [makeUpcomingEventsFixture()[0]],
  })

  try {
    await signInAsCustomer(email, password)

    expect(screen.getByRole('button', { name: /^explore events$/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^my bookings$/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^sign out$/i })).toBeNull()

    const accountMenuButton = screen.getByRole('button', { name: /account menu/i })
    expect(accountMenuButton.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(accountMenuButton)
    expect(accountMenuButton.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(email)).toBeTruthy()
    expect(screen.getByRole('button', { name: /^sign out$/i })).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(accountMenuButton.getAttribute('aria-expanded')).toBe('false')
    })
    expect(screen.queryByRole('button', { name: /^sign out$/i })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))
    await screen.findByRole('heading', { name: /my bookings/i })

    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /^explore events$/i }))
    await screen.findByRole('heading', { name: /^upcoming events$/i })

    const mobileNavToggle = screen.getByRole('button', { name: /navigation menu/i })
    expect(mobileNavToggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(mobileNavToggle)
    expect(mobileNavToggle.getAttribute('aria-expanded')).toBe('true')
  } finally {
    fetchMock.mockRestore()
  }
})

test('hero carousel avoids duplicating featured event, updates live booking total, and opens booking from Book Now', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-hero-carousel-token'
  const events = makeUpcomingEventsFixture()
  const fetchMock = mockCustomerDiscoveryFetch({ accessToken, email, events })

  try {
    await signInAsCustomer(email, password)

    await screen.findByText('Hyderabad Jazz Night')
    expect(screen.getAllByText('Hyderabad Jazz Night')).toHaveLength(1)
    expect(screen.getAllByText('Tech Meetup')).toHaveLength(1)
    expect(screen.getAllByText('Acoustic Vinyl Evening')).toHaveLength(1)

    const featuredSection = screen.getByRole('region', { name: /featured event/i })
    expect(within(featuredSection).getByText('Hyderabad Jazz Night')).toBeTruthy()
    expect(within(featuredSection).getByText(/City Hall/)).toBeTruthy()

    const posterImages = screen.getAllByRole('presentation')
    expect(posterImages.length).toBeGreaterThanOrEqual(3)
    for (const image of posterImages) {
      expect((image as HTMLImageElement).getAttribute('src')).toBeTruthy()
    }

    expect(screen.queryByLabelText(/^tickets$/i)).toBeNull()

    const nextSlideButton = within(featuredSection).getByRole('button', {
      name: /next featured event/i,
    })
    fireEvent.click(nextSlideButton)
    expect(within(featuredSection).getByText('Tech Meetup')).toBeTruthy()
    expect(screen.getAllByText('Tech Meetup')).toHaveLength(1)
    expect(screen.getAllByText('Hyderabad Jazz Night')).toHaveLength(1)

    const previousSlideButton = within(featuredSection).getByRole('button', {
      name: /previous featured event/i,
    })
    fireEvent.click(previousSlideButton)
    expect(within(featuredSection).getByText('Hyderabad Jazz Night')).toBeTruthy()

    fireEvent.click(within(featuredSection).getByRole('button', { name: /^book now$/i }))

    const bookingDrawer = await screen.findByRole('dialog')
    expect(within(bookingDrawer).getByRole('presentation').getAttribute('src')).toBeTruthy()
    expect(within(bookingDrawer).getByText('Hyderabad Jazz Night')).toBeTruthy()
    expect(within(bookingDrawer).getByText(/City Hall/)).toBeTruthy()

    const ticketsInput = within(bookingDrawer).getByLabelText(/^tickets$/i) as HTMLInputElement
    expect(ticketsInput.value).toBe('1')
    expect(within(bookingDrawer).getAllByText(/249\.50/).length).toBeGreaterThanOrEqual(1)

    fireEvent.click(within(bookingDrawer).getByRole('button', { name: /increase tickets/i }))
    expect(ticketsInput.value).toBe('2')
    expect(within(bookingDrawer).getByText(/499\.00/)).toBeTruthy()

    fireEvent.click(within(bookingDrawer).getByRole('button', { name: /decrease tickets/i }))
    expect(ticketsInput.value).toBe('1')

    fireEvent.click(within(bookingDrawer).getByRole('button', { name: /increase tickets/i }))
    expect(ticketsInput.value).toBe('2')

    fireEvent.click(within(bookingDrawer).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/events/42/book', 'POST')).toHaveLength(1)
    })

    const [, bookOptions] = findRequestCalls(fetchMock, '/api/events/42/book', 'POST')[0]
    expect(JSON.parse(String(bookOptions?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '249.50',
      expected_venue: events[0].venue,
      expected_starts_at: events[0].starts_at,
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    const confirmation = await screen.findByRole('status')
    expect(confirmation.textContent).toMatch(/\b501\b/)

    const techCard = screen
      .getByRole('heading', { name: 'Tech Meetup' })
      .closest<HTMLElement>('li, article')
    expect(techCard).not.toBeNull()
    if (!techCard) {
      throw new Error('Expected Tech Meetup inside a poster card')
    }
    expect(within(techCard).queryByLabelText(/^tickets$/i)).toBeNull()
    fireEvent.click(within(techCard).getByRole('button', { name: /^book now$/i }))

    const techDrawer = await screen.findByRole('dialog')
    expect(within(techDrawer).getByText('Tech Meetup')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  } finally {
    fetchMock.mockRestore()
  }
})

test('expandable filters, category shortcuts, active filter indicators, and Clear filters call search API cleanly', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-filters-shortcuts-token'
  const events = makeUpcomingEventsFixture()
  const fetchMock = mockCustomerDiscoveryFetch({ accessToken, email, events })

  try {
    await signInAsCustomer(email, password)
    await screen.findByText('Hyderabad Jazz Night')

    expect(screen.getByLabelText(/^event name$/i)).toBeTruthy()
    expect(screen.queryByLabelText(/^venue$/i)).toBeNull()
    expect(screen.queryByLabelText(/^minimum price$/i)).toBeNull()

    const filtersButton = screen.getByRole('button', { name: /^filters/i })
    expect(filtersButton.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(filtersButton)
    expect(filtersButton.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByLabelText(/^venue$/i)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^tech$/i }))

    await waitFor(() => {
      const searchCalls = findRequestCalls(fetchMock, '/api/events/search', 'GET')
      expect(searchCalls.length).toBeGreaterThanOrEqual(1)
      const [lastUrl] = searchCalls[searchCalls.length - 1]
      expect(String(lastUrl)).toContain('category=tech')
    })

    await waitFor(() => {
      expect(screen.queryByText('Hyderabad Jazz Night')).toBeNull()
    })
    expect(screen.getByText('Tech Meetup')).toBeTruthy()

    const clearFiltersButton = screen.getByRole('button', { name: /^clear filters$/i })
    expect(screen.getByText(/category:\s*tech/i)).toBeTruthy()

    fireEvent.click(clearFiltersButton)

    await waitFor(() => {
      expect(screen.getByText('Hyderabad Jazz Night')).toBeTruthy()
    })
    expect(screen.getByText('Tech Meetup')).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})


test('booking drawer renders via portal into document.body with scroll lock, sticky total/action footer, and Indian digit grouping', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-portal-inr-token'
  const highPriceEvent: MockEventRecord = {
    id: 42,
    event_code: 'EVT-HYD-1499',
    name: 'Hyderabad Midnight Music Festival',
    venue: 'Gachibowli Stadium, Hyderabad',
    category: 'music',
    starts_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    ticket_price: '1499.00',
    seats_available: 10,
  }
  const fetchMock = mockCustomerDiscoveryFetch({
    accessToken,
    email,
    events: [highPriceEvent],
  })

  try {
    expect(document.body.style.overflow).toBe('')
    await signInAsCustomer(email, password)

    await screen.findByRole('heading', { name: 'Hyderabad Midnight Music Festival' })
    expect(screen.getByText('1,499.00')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^book now$/i }))

    const drawer = await screen.findByRole('dialog')
    expect(drawer.closest('main')).toBeNull()
    const backdrop = drawer.parentElement
    expect(backdrop?.parentElement).toBe(document.body)
    expect(backdrop?.className).toContain('fixed')
    expect(backdrop?.className).toContain('inset-0')
    expect(document.body.style.overflow).toBe('hidden')

    const stickyFooter = drawer.querySelector<HTMLElement>('[data-testid="booking-drawer-footer"]')
    expect(stickyFooter).not.toBeNull()
    if (!stickyFooter) {
      throw new Error('Expected booking drawer sticky footer')
    }
    expect(within(stickyFooter).getByText(/1,499\.00/)).toBeTruthy()
    expect(within(stickyFooter).getByRole('button', { name: /^book$/i })).toBeTruthy()

    fireEvent.click(within(drawer).getByRole('button', { name: /increase tickets/i }))
    expect(within(stickyFooter).getByText(/2,998\.00/)).toBeTruthy()

    fireEvent.keyDown(window, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.body.style.overflow).toBe('')

    fireEvent.click(screen.getByRole('button', { name: /^book now$/i }))
    const reopenedDrawer = await screen.findByRole('dialog')
    expect(document.body.style.overflow).toBe('hidden')
    const reopenedFooter = reopenedDrawer.querySelector<HTMLElement>(
      '[data-testid="booking-drawer-footer"]',
    )
    expect(reopenedFooter).not.toBeNull()
    if (!reopenedFooter) {
      throw new Error('Expected reopened booking drawer sticky footer')
    }

    fireEvent.click(within(reopenedFooter).getByRole('button', { name: /^book$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/events/42/book', 'POST')).toHaveLength(1)
    })
    const [, bookOptions] = findRequestCalls(fetchMock, '/api/events/42/book', 'POST')[0]
    expect(JSON.parse(String(bookOptions?.body))).toEqual({
      tickets: 2,
      expected_ticket_price: '1499.00',
      expected_venue: highPriceEvent.venue,
      expected_starts_at: highPriceEvent.starts_at,
    })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.body.style.overflow).toBe('')
  } finally {
    document.body.style.overflow = ''
    fetchMock.mockRestore()
  }
})

test('no-results empty state shows illustration with Clear filters button and search bar reflects name filtering', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-empty-state-token'
  const events = makeUpcomingEventsFixture()
  const fetchMock = mockCustomerDiscoveryFetch({ accessToken, email, events })

  try {
    await signInAsCustomer(email, password)
    await screen.findByText('Hyderabad Jazz Night')

    const searchInput = screen.getByLabelText(/^event name$/i) as HTMLInputElement
    expect(searchInput.placeholder.toLowerCase()).toContain('name')
    expect(searchInput.placeholder.toLowerCase()).not.toMatch(/venue|comedy|festival/)

    fireEvent.change(searchInput, { target: { value: 'nonexistent-event-xyz' } })
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }))

    const emptyMessage = await screen.findByText(/no upcoming events match your search filters/i)
    const emptyContainer = emptyMessage.closest<HTMLElement>('div, section')
    expect(emptyContainer).not.toBeNull()
    if (!emptyContainer) {
      throw new Error('Expected empty-state container element')
    }

    expect(emptyContainer.querySelector('svg')).not.toBeNull()
    const emptyClearButton = within(emptyContainer).getByRole('button', {
      name: /^clear filters$/i,
    })
    fireEvent.click(emptyClearButton)

    await waitFor(() => {
      expect(screen.getByText('Hyderabad Jazz Night')).toBeTruthy()
    })
  } finally {
    fetchMock.mockRestore()
  }
})
