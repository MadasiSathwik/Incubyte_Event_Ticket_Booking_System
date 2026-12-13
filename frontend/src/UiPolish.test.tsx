import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import FeaturedEventHero from './FeaturedEventHero'
import { FALLBACK_EVENT_ARTWORK, resolveEventArtwork } from './eventArtwork'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface SeededTestEvent {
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

const DEMO_CATALOGUE_FIXTURE: SeededTestEvent[] = [
  {
    id: 1,
    event_code: 'MUSIC001',
    name: 'Hyderabad Midnight Music Festival',
    venue: 'Gachibowli Stadium, Hyderabad',
    category: 'music',
    starts_at: '2035-12-31T16:30:00+00:00',
    ticket_price: '1499.00',
    seats_available: 240,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 2,
    event_code: 'DEMO-DECCAN-INDIE',
    name: 'Deccan Indie Nights',
    venue: 'Shilpakala Vedika, Hyderabad',
    category: 'concert',
    starts_at: '2035-11-14T13:30:00+00:00',
    ticket_price: '799.00',
    seats_available: 120,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 3,
    event_code: 'DEMO-NEON-BEATS',
    name: 'Neon Beats Festival',
    venue: 'HITEX Exhibition Grounds, Hyderabad',
    category: 'concert',
    starts_at: '2035-11-28T14:30:00+00:00',
    ticket_price: '1299.00',
    seats_available: 250,
    booking_opens_at: '2035-11-20T09:00:00+00:00',
    release_status: 'scheduled',
  },
  {
    id: 4,
    event_code: 'DEMO-MIDNIGHT-CARNIVAL',
    name: 'Midnight Carnival',
    venue: 'Boulder Hills Arena, Hyderabad',
    category: 'concert',
    starts_at: '2035-12-06T15:00:00+00:00',
    ticket_price: '1999.00',
    seats_available: 180,
    booking_opens_at: '2035-11-25T09:00:00+00:00',
    release_status: 'scheduled',
  },
  {
    id: 5,
    event_code: 'DEMO-HYD-ACOUSTIC',
    name: 'Hyderabad Acoustic Sessions',
    venue: 'Lamakaan Courtyard, Hyderabad',
    category: 'music',
    starts_at: '2035-11-16T13:00:00+00:00',
    ticket_price: '499.00',
    seats_available: 65,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 6,
    event_code: 'DEMO-CLASSICAL-MUSIC',
    name: 'Classical Music Evening',
    venue: 'Ravindra Bharathi Auditorium, Hyderabad',
    category: 'music',
    starts_at: '2035-11-22T12:30:00+00:00',
    ticket_price: '650.00',
    seats_available: 140,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 7,
    event_code: 'DEMO-SUNSET-SESSIONS',
    name: 'Sunset Music Sessions',
    venue: 'Golconda Fort Amphitheatre, Hyderabad',
    category: 'music',
    starts_at: '2035-12-10T12:00:00+00:00',
    ticket_price: '899.00',
    seats_available: 90,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 8,
    event_code: 'DEMO-LAUGH-LIVE',
    name: 'Laugh Out Loud Live',
    venue: 'Heart Cup Comedy Room, Jubilee Hills',
    category: 'comedy',
    starts_at: '2035-11-15T14:00:00+00:00',
    ticket_price: '499.00',
    seats_available: 75,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 9,
    event_code: 'DEMO-WEEKEND-COMEDY',
    name: 'The Weekend Comedy Club',
    venue: 'The Comedy Theater, Gachibowli',
    category: 'comedy',
    starts_at: '2035-11-23T14:30:00+00:00',
    ticket_price: '399.00',
    seats_available: 6,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 10,
    event_code: 'DEMO-STANDUP-SATURDAY',
    name: 'Stand Up Saturday',
    venue: 'Banjara Cellar Studio, Hyderabad',
    category: 'comedy',
    starts_at: '2035-11-29T14:30:00+00:00',
    ticket_price: '449.00',
    seats_available: 0,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 11,
    event_code: 'DEMO-LAST-CURTAIN',
    name: 'The Last Curtain',
    venue: 'Saptaparni Cultural Hall, Banjara Hills',
    category: 'theater',
    starts_at: '2035-11-18T13:00:00+00:00',
    ticket_price: '550.00',
    seats_available: 85,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 12,
    event_code: 'DEMO-SHAKESPEARE-NIGHT',
    name: 'A Night of Shakespeare',
    venue: 'Ranga Mandapam Playhouse, Hyderabad',
    category: 'theater',
    starts_at: '2035-12-03T13:30:00+00:00',
    ticket_price: '699.00',
    seats_available: 110,
    booking_opens_at: '2035-11-24T09:00:00+00:00',
    release_status: 'scheduled',
  },
  {
    id: 13,
    event_code: 'DEMO-AI-FUTURE',
    name: 'Future of Artificial Intelligence',
    venue: 'HICC Novotel Convention Centre, Hyderabad',
    category: 'tech',
    starts_at: '2035-11-19T04:30:00+00:00',
    ticket_price: '1499.00',
    seats_available: 200,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 14,
    event_code: 'DEMO-OPEN-SOURCE',
    name: 'Open Source Community Meetup',
    venue: 'T-Hub 2.0 Auditorium, Madhapur',
    category: 'tech',
    starts_at: '2035-11-24T05:00:00+00:00',
    ticket_price: '0.00',
    seats_available: 150,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 15,
    event_code: 'DEMO-DEVELOPER-SUMMIT',
    name: 'India Developer Summit',
    venue: 'Hyderabad International Convention Hall',
    category: 'tech',
    starts_at: '2035-12-08T04:00:00+00:00',
    ticket_price: '2499.00',
    seats_available: 300,
    booking_opens_at: '2035-11-26T09:00:00+00:00',
    release_status: 'scheduled',
  },
  {
    id: 16,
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
    id: 17,
    event_code: 'DEMO-HYD-CRICKET',
    name: 'Hyderabad Premier Cricket Night',
    venue: 'Rajiv Gandhi International Stadium, Uppal',
    category: 'sports',
    starts_at: '2035-11-27T13:30:00+00:00',
    ticket_price: '1199.00',
    seats_available: 400,
    booking_opens_at: null,
    release_status: 'released',
  },
  {
    id: 18,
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
  {
    id: 19,
    event_code: 'DEMO-CITY-FOOTBALL',
    name: 'City Football Championship',
    venue: 'Lal Bahadur Shastri Stadium, Hyderabad',
    category: 'sports',
    starts_at: '2035-12-12T12:00:00+00:00',
    ticket_price: '799.00',
    seats_available: 9,
    booking_opens_at: null,
    release_status: 'released',
  },
]

test('resolveEventArtwork assigns distinct local assets across the 19-event catalogue and deterministic category fallbacks', () => {
  const artworkByEvent = DEMO_CATALOGUE_FIXTURE.map((event) =>
    resolveEventArtwork(event.category, {
      eventCode: event.event_code,
      eventName: event.name,
      eventId: event.id,
    }),
  )

  expect(artworkByEvent.every((url) => url.length > 0)).toBe(true)
  expect(new Set(artworkByEvent).size).toBe(19)

  // Determinism for newly created admin events without seeded keywords
  const customSportsPool = [501, 502, 503, 504, 505, 506].map((eventId) =>
    resolveEventArtwork('sports', {
      eventCode: `CUSTOM-${eventId}`,
      eventName: `Exhibition Tournament ${eventId}`,
      eventId,
    }),
  )
  expect(new Set(customSportsPool).size).toBeGreaterThanOrEqual(2)
  expect(
    resolveEventArtwork('sports', {
      eventCode: 'CUSTOM-501',
      eventName: 'Exhibition Tournament 501',
      eventId: 501,
    }),
  ).toBe(customSportsPool[0])

  // Unmapped categories always resolve consistently regardless of identity metadata
  expect(
    resolveEventArtwork('unmapped-genre', {
      eventCode: 'ART-999',
      eventName: 'Experimental Soundscapes',
      eventId: 999,
    }),
  ).toBe(FALLBACK_EVENT_ARTWORK)
  expect(resolveEventArtwork('unmapped-genre')).toBe(FALLBACK_EVENT_ARTWORK)
})

test('keeps distinct category event artwork consistent across hero, discovery cards, booking drawer, and wallet', async () => {
  const cricketEvent = DEMO_CATALOGUE_FIXTURE[16]
  const badmintonEvent = DEMO_CATALOGUE_FIXTURE[17]

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.pathname + input.search
          : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: 'customer-artwork-token', token_type: 'bearer' }),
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
      return new Response(JSON.stringify([cricketEvent, badmintonEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/bookings/me' && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: 905,
            event_id: badmintonEvent.id,
            event_code: badmintonEvent.event_code,
            event_name: badmintonEvent.name,
            category: badmintonEvent.category,
            venue: badmintonEvent.venue,
            starts_at: badmintonEvent.starts_at,
            tickets: 2,
            total_price: '1198.00',
            booked_at: '2026-12-10T10:00:00+00:00',
            status: 'confirmed',
            can_cancel: true,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    return new Response(JSON.stringify({ detail: `Unhandled route: ${method} ${requestUrl}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'fan@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret-pass' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  const heroRegion = await screen.findByRole('region', { name: /featured event/i })
  expect(
    within(heroRegion).getByRole('heading', { name: /hyderabad premier cricket night/i }),
  ).toBeTruthy()

  const heroImageSrc = within(heroRegion).getByRole('presentation').getAttribute('src')
  expect(heroImageSrc).toBeTruthy()

  const allEventsGrid = screen.getByRole('region', { name: /more upcoming events/i })
  const badmintonHeading = within(allEventsGrid).getByRole('heading', {
    name: /championship badminton finals/i,
  })
  const badmintonCard = badmintonHeading.closest('article')
  expect(badmintonCard).not.toBeNull()

  const badmintonCardSrc = within(badmintonCard!).getByRole('presentation').getAttribute('src')
  expect(badmintonCardSrc).toBeTruthy()
  expect(badmintonCardSrc).not.toBe(heroImageSrc)

  fireEvent.click(within(badmintonCard!).getByRole('button', { name: /^book now$/i }))

  const dialog = await screen.findByRole('dialog')
  const drawerImageSrc = within(dialog).getByRole('presentation').getAttribute('src')
  expect(drawerImageSrc).toBe(badmintonCardSrc)

  fireEvent.click(within(dialog).getByRole('button', { name: /close booking panel/i }))
  fireEvent.click(screen.getByRole('button', { name: /^my bookings$/i }))

  const walletTicketHeading = await screen.findByRole('heading', {
    name: /championship badminton finals/i,
  })
  const walletCard = walletTicketHeading.closest('article')
  expect(walletCard).not.toBeNull()

  const walletImageSrc = within(walletCard!).getByRole('presentation').getAttribute('src')
  expect(walletImageSrc).toBe(badmintonCardSrc)
})

function FeaturedHeroHarness({ events }: { events: SeededTestEvent[] }) {
  const [index, setIndex] = useState(0)
  return (
    <FeaturedEventHero
      event={events[index]}
      featuredIndex={index}
      totalEvents={events.length}
      isAnyBookingPending={false}
      bookingError={null}
      onPreviousSlide={() => setIndex((current) => (current - 1 + events.length) % events.length)}
      onNextSlide={() => setIndex((current) => (current + 1) % events.length)}
      onSelectSlide={setIndex}
      onBookNow={vi.fn()}
    />
  )
}

test('featured carousel replaces 19 pagination dots with a compact progress indicator and supports arrow keys', () => {
  render(<FeaturedHeroHarness events={DEMO_CATALOGUE_FIXTURE} />)

  // Should not render per-slide pagination dots when populated with 19 events
  expect(screen.queryAllByRole('button', { name: /show featured event/i })).toHaveLength(0)

  expect(screen.getByText('01 / 19')).toBeTruthy()
  const progressBar = screen.getByRole('progressbar')
  expect(progressBar.getAttribute('aria-valuemin')).toBe('1')
  expect(progressBar.getAttribute('aria-valuemax')).toBe('19')
  expect(progressBar.getAttribute('aria-valuenow')).toBe('1')

  const carouselRegion = screen.getByRole('region', { name: /featured event/i })
  fireEvent.keyDown(carouselRegion, { key: 'ArrowRight' })

  expect(screen.getByText('02 / 19')).toBeTruthy()
  expect(screen.getByRole('heading', { name: /deccan indie nights/i })).toBeTruthy()
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('2')

  fireEvent.keyDown(carouselRegion, { key: 'ArrowLeft' })
  fireEvent.keyDown(carouselRegion, { key: 'ArrowLeft' })

  expect(screen.getByText('19 / 19')).toBeTruthy()
  expect(
    screen.getByRole('heading', { name: /city football championship/i }),
  ).toBeTruthy()
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('19')
})

test('admin catalogue and bookings format populated INR currency cleanly with clear status separation', async () => {
  const adminEvents = [
    DEMO_CATALOGUE_FIXTURE[12], // 1499.00, released
    DEMO_CATALOGUE_FIXTURE[13], // 0.00, free meetup
    DEMO_CATALOGUE_FIXTURE[14], // 2499.00, scheduled
    DEMO_CATALOGUE_FIXTURE[15], // 1799.00, sold out
  ]

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.pathname + input.search
          : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const [pathname] = requestUrl.split('?')

    if (pathname === '/api/auth/login' && method === 'POST') {
      return new Response(
        JSON.stringify({ access_token: 'admin-polish-token', token_type: 'bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return new Response(JSON.stringify({ email: 'admin@example.com', role: 'admin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events' && method === 'GET') {
      return new Response(JSON.stringify(adminEvents), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/admin/bookings' && method === 'GET') {
      return new Response(
        JSON.stringify([
          {
            id: 501,
            customer_email: 'priya@example.com',
            event_id: 13,
            event_code: 'DEMO-AI-FUTURE',
            event_name: 'Future of Artificial Intelligence',
            venue: 'HICC Novotel Convention Centre, Hyderabad',
            starts_at: '2035-11-19T04:30:00+00:00',
            tickets: 2,
            total_price: '2998.00',
            booked_at: '2026-12-10T09:15:00+00:00',
            status: 'confirmed',
          },
          {
            id: 500,
            customer_email: 'arjun@example.com',
            event_id: 1,
            event_code: 'MUSIC001',
            event_name: 'Hyderabad Midnight Music Festival',
            venue: 'Gachibowli Stadium, Hyderabad',
            starts_at: '2035-12-31T16:30:00+00:00',
            tickets: 1,
            total_price: '1499.00',
            booked_at: '2026-12-09T11:30:00+00:00',
            status: 'cancelled',
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }

    return new Response(JSON.stringify({ detail: `Unhandled route: ${method} ${requestUrl}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })

  render(<App />)

  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'admin@example.com' } })
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'admin-secret' } })
  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  const aiHeading = await screen.findByRole('heading', {
    name: /future of artificial intelligence/i,
  })
  const aiCard = aiHeading.closest<HTMLElement>('li, article')
  expect(aiCard).not.toBeNull()
  if (!aiCard) {
    throw new Error('Expected AI conference event card to exist')
  }

  expect(within(aiCard).getByText(/₹1,499\.00/)).toBeTruthy()
  expect(within(aiCard).getByText(/^200 seats available$/i)).toBeTruthy()
  expect(within(aiCard).getByText(/^booking open$/i)).toBeTruthy()

  const summitCard = screen
    .getByRole('heading', { name: /india developer summit/i })
    .closest<HTMLElement>('li, article')
  expect(summitCard).not.toBeNull()
  if (!summitCard) {
    throw new Error('Expected India Developer Summit event card to exist')
  }
  expect(within(summitCard).getByText(/₹2,499\.00/)).toBeTruthy()
  expect(within(summitCard).getByText(/^scheduled$/i)).toBeTruthy()

  const meetupCard = screen
    .getByRole('heading', { name: /open source community meetup/i })
    .closest<HTMLElement>('li, article')
  expect(meetupCard).not.toBeNull()
  if (!meetupCard) {
    throw new Error('Expected Open Source Community Meetup event card to exist')
  }
  expect(within(meetupCard).getByText(/free|₹0\.00/i)).toBeTruthy()

  await waitFor(() => {
    expect(screen.getByRole('button', { name: /^all bookings$/i })).toBeTruthy()
  })
  fireEvent.click(screen.getByRole('button', { name: /^all bookings$/i }))

  expect(await screen.findByText(/₹2,998\.00/)).toBeTruthy()
  expect(screen.getByText(/₹1,499\.00/)).toBeTruthy()
})
