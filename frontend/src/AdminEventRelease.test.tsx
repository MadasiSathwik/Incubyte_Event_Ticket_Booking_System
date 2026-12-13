import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { formatLocalDateTime } from './formatting'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type FetchCall = Parameters<typeof fetch>

interface MockReleaseEventRecord {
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

function toLocalDateTimeInputValue(isoOrDate: string | Date): string {
  const parsed = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate)
  const year = String(parsed.getFullYear()).padStart(4, '0')
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  const hours = String(parsed.getHours()).padStart(2, '0')
  const minutes = String(parsed.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

function futureUtcDate(daysFromNow: number, hours = 18, minutes = 30): Date {
  const date = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000)
  date.setSeconds(0, 0)
  date.setHours(hours, minutes, 0, 0)
  return date
}

function resolveReleaseStatus(bookingOpensAt: string | null): 'scheduled' | 'released' {
  if (bookingOpensAt === null) {
    return 'released'
  }
  const timestamp = Date.parse(bookingOpensAt)
  return !Number.isNaN(timestamp) && timestamp > Date.now() ? 'scheduled' : 'released'
}

function mockAdminReleaseFetch(options?: {
  role?: 'admin' | 'user'
  email?: string
  accessToken?: string
  initialEvents?: MockReleaseEventRecord[]
  putConflictDetail?: string
}) {
  const role = options?.role ?? 'admin'
  const email = options?.email ?? (role === 'admin' ? 'admin@example.com' : 'customer@example.com')
  const accessToken = options?.accessToken ?? `fictional-${role}-release-token`
  let events: MockReleaseEventRecord[] = (options?.initialEvents ?? []).map((event) => ({ ...event }))
  let nextEventId = events.reduce((maxId, event) => Math.max(maxId, event.id), 100)

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = getRequestUrl(input)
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
      return new Response(JSON.stringify({ email, role }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    if (pathname === '/api/events' && method === 'GET') {
      const params = new URLSearchParams(rawQuery)
      const includeRelease = params.get('include_release') === 'true'
      const body = events.map((event) => {
        if (includeRelease) {
          return event
        }
        const { booking_opens_at: _opensAt, release_status: _status, ...publicEvent } = event
        return publicEvent
      })
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/events' && method === 'POST') {
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as {
        event_code: string
        name: string
        venue: string
        category: string
        starts_at: string
        ticket_price: string | number
        seats_available: number
        booking_opens_at?: string | null
      }
      nextEventId += 1
      const opensAt = parsed.booking_opens_at ?? null
      const created: MockReleaseEventRecord = {
        id: nextEventId,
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
        booking_opens_at: opensAt,
        release_status: resolveReleaseStatus(opensAt),
      }
      events = [...events, created]
      return new Response(JSON.stringify({ id: created.id, event_code: created.event_code }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const editMatch = /^\/api\/events\/(\d+)$/.exec(pathname)
    if (editMatch && method === 'PUT') {
      const targetId = Number(editMatch[1])
      if (options?.putConflictDetail !== undefined) {
        return new Response(JSON.stringify({ detail: options.putConflictDetail }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as {
        event_code: string
        name: string
        venue: string
        category: string
        starts_at: string
        ticket_price: string | number
        seats_available: number
        booking_opens_at?: string | null
      }
      const existing = events.find((event) => event.id === targetId)
      if (!existing) {
        return new Response(JSON.stringify({ detail: 'Event not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const hasReleaseField = Object.prototype.hasOwnProperty.call(parsed, 'booking_opens_at')
      const updatedBookingOpensAt = hasReleaseField
        ? (parsed.booking_opens_at ?? null)
        : existing.booking_opens_at

      const updated: MockReleaseEventRecord = {
        ...existing,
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
        booking_opens_at: updatedBookingOpensAt,
        release_status: resolveReleaseStatus(updatedBookingOpensAt),
      }
      events = events.map((event) => (event.id === targetId ? updated : event))
      return new Response(JSON.stringify({ id: updated.id, event_code: updated.event_code }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const addSeatsMatch = /^\/api\/events\/(\d+)\/add-seats$/.exec(pathname)
    if (addSeatsMatch && method === 'POST') {
      const targetId = Number(addSeatsMatch[1])
      const rawBody = typeof init?.body === 'string' ? init.body : '{}'
      const parsed = JSON.parse(rawBody) as { seats?: unknown }
      const addedSeats = typeof parsed.seats === 'number' ? parsed.seats : 0
      let updatedSeats = 0
      events = events.map((event) => {
        if (event.id === targetId) {
          updatedSeats = event.seats_available + addedSeats
          return { ...event, seats_available: updatedSeats }
        }
        return event
      })
      return new Response(JSON.stringify({ id: targetId, seats_available: updatedSeats }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (editMatch && method === 'DELETE') {
      const targetId = Number(editMatch[1])
      events = events.filter((event) => event.id !== targetId)
      return new Response(null, { status: 204 })
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

function findApiCalls(
  fetchMock: ReturnType<typeof mockAdminReleaseFetch>,
  pathnameTarget: string,
  methodTarget: string,
): FetchCall[] {
  return fetchMock.mock.calls.filter((call) => {
    const [input, init] = call
    const [pathname] = getRequestUrl(input).split('?')
    const method = (init?.method ?? 'GET').toUpperCase()
    return pathname === pathnameTarget && method === methodTarget.toUpperCase()
  })
}

async function signInAsAdmin(email = 'admin@example.com', password = 'correct-horse-battery-staple') {
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: /sign in/i }))
  const heading = await screen.findByRole('heading', { name: /^event management$/i })
  const adminSection = heading.closest<HTMLElement>('section, main')
  expect(adminSection).not.toBeNull()
  if (!adminSection) {
    throw new Error('Expected Event management heading inside section/main')
  }
  return adminSection
}

function fillCoreEventFields(
  formScope: ReturnType<typeof within>,
  values: {
    eventCode: string
    name: string
    venue: string
    category: string
    startsAtLocal: string
    ticketPrice: string
    seatsAvailable: string
  },
) {
  fireEvent.change(formScope.getByLabelText(/^event code$/i), {
    target: { value: values.eventCode },
  })
  fireEvent.change(formScope.getByLabelText(/^event name$/i), {
    target: { value: values.name },
  })
  fireEvent.change(formScope.getByLabelText(/^venue$/i), {
    target: { value: values.venue },
  })
  fireEvent.change(formScope.getByLabelText(/^category$/i), {
    target: { value: values.category },
  })
  fireEvent.change(formScope.getByLabelText(/^start date and time$/i), {
    target: { value: values.startsAtLocal },
  })
  fireEvent.change(formScope.getByLabelText(/^ticket price$/i), {
    target: { value: values.ticketPrice },
  })
  fireEvent.change(formScope.getByLabelText(/^available seats$/i), {
    target: { value: values.seatsAvailable },
  })
}

async function openCreateForm() {
  fireEvent.click(screen.getByRole('button', { name: /^create event$/i }))
  const eventCodeInput = await screen.findByLabelText(/^event code$/i)
  const form = eventCodeInput.closest('form')
  expect(form).not.toBeNull()
  if (!form) {
    throw new Error('Expected Create event form element')
  }
  return within(form)
}

async function openEditFormForEvent(adminSection: HTMLElement, eventName: string) {
  const nameNode = await within(adminSection).findByText(eventName)
  const card = nameNode.closest<HTMLElement>('li, article, tr') ?? adminSection
  fireEvent.click(within(card).getByRole('button', { name: /^edit$/i }))
  const saveButton = await within(adminSection).findByRole('button', { name: /^save changes$/i })
  const form = saveButton.closest('form')
  expect(form).not.toBeNull()
  if (!form) {
    throw new Error('Expected Edit event form element')
  }
  return within(form)
}

test('1. admin creation offers Release immediately by default and reveals Release date and time when Schedule release is chosen', async () => {
  const fetchMock = mockAdminReleaseFetch()

  try {
    render(<App />)
    await signInAsAdmin()

    const formScope = await openCreateForm()

    const releaseImmediately = formScope.getByRole('radio', {
      name: /^release immediately$/i,
    }) as HTMLInputElement
    const scheduleRelease = formScope.getByRole('radio', {
      name: /^schedule release$/i,
    }) as HTMLInputElement

    expect(releaseImmediately.checked).toBe(true)
    expect(scheduleRelease.checked).toBe(false)
    expect(formScope.queryByLabelText(/^release date and time$/i)).toBeNull()

    fireEvent.click(scheduleRelease)
    expect(scheduleRelease.checked).toBe(true)
    expect(releaseImmediately.checked).toBe(false)

    const releaseDateTimeInput = formScope.getByLabelText(
      /^release date and time$/i,
    ) as HTMLInputElement
    expect(releaseDateTimeInput.type).toBe('datetime-local')
  } finally {
    fetchMock.mockRestore()
  }
})

test('2. scheduled creation converts the local release timestamp to a UTC ISO string', async () => {
  const accessToken = 'fictional-scheduled-create-token'
  const localRelease = toLocalDateTimeInputValue(futureUtcDate(7, 11, 15))
  const localStart = toLocalDateTimeInputValue(futureUtcDate(14, 19, 30))
  const fetchMock = mockAdminReleaseFetch({ accessToken })

  try {
    render(<App />)
    await signInAsAdmin()

    const formScope = await openCreateForm()
    fillCoreEventFields(formScope, {
      eventCode: 'EVT-REL-201',
      name: 'Deccan Scheduled Symphony',
      venue: 'Chowmahalla Palace',
      category: 'concert',
      startsAtLocal: localStart,
      ticketPrice: '799.00',
      seatsAvailable: '180',
    })

    fireEvent.click(formScope.getByRole('radio', { name: /^schedule release$/i }))
    fireEvent.change(formScope.getByLabelText(/^release date and time$/i), {
      target: { value: localRelease },
    })

    fireEvent.click(formScope.getByRole('button', { name: /^create event$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events', 'POST')).toHaveLength(1)
    })

    const postCall = findApiCalls(fetchMock, '/api/events', 'POST')[0]
    expect(getCallHeaders(postCall).get('authorization')).toBe(`Bearer ${accessToken}`)
    const parsedBody = JSON.parse(String(postCall[1]?.body)) as {
      starts_at?: unknown
      booking_opens_at?: unknown
    }

    expect(typeof parsedBody.booking_opens_at).toBe('string')
    expect(String(parsedBody.booking_opens_at)).toMatch(/(?:Z|\+00:00)$/i)
    expect(new Date(String(parsedBody.booking_opens_at)).getTime()).toBe(
      new Date(localRelease).getTime(),
    )
    expect(new Date(String(parsedBody.starts_at)).getTime()).toBe(new Date(localStart).getTime())
  } finally {
    fetchMock.mockRestore()
  }
})

test('3. immediate creation preserves the existing API contract without a scheduled release time', async () => {
  const localStart = toLocalDateTimeInputValue(futureUtcDate(14, 19, 30))
  const fetchMock = mockAdminReleaseFetch()

  try {
    render(<App />)
    await signInAsAdmin()

    const formScope = await openCreateForm()
    fillCoreEventFields(formScope, {
      eventCode: 'EVT-IMM-101',
      name: 'Hyderabad Open Mic',
      venue: 'Lamakaan',
      category: 'comedy',
      startsAtLocal: localStart,
      ticketPrice: '199.00',
      seatsAvailable: '60',
    })

    const releaseImmediately = formScope.getByRole('radio', {
      name: /^release immediately$/i,
    }) as HTMLInputElement
    expect(releaseImmediately.checked).toBe(true)

    fireEvent.click(formScope.getByRole('button', { name: /^create event$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events', 'POST')).toHaveLength(1)
    })

    const postCall = findApiCalls(fetchMock, '/api/events', 'POST')[0]
    const parsedBody = JSON.parse(String(postCall[1]?.body)) as Record<string, unknown>
    expect(parsedBody.event_code).toBe('EVT-IMM-101')
    expect(parsedBody.booking_opens_at ?? null).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

test('4. missing scheduled release time blocks submission and displays an accessible validation error', async () => {
  const localStart = toLocalDateTimeInputValue(futureUtcDate(14, 19, 30))
  const fetchMock = mockAdminReleaseFetch()

  try {
    render(<App />)
    await signInAsAdmin()

    const formScope = await openCreateForm()
    fillCoreEventFields(formScope, {
      eventCode: 'EVT-MISS-1',
      name: 'Missing Release Time Concert',
      venue: 'City Hall',
      category: 'music',
      startsAtLocal: localStart,
      ticketPrice: '299.00',
      seatsAvailable: '50',
    })

    fireEvent.click(formScope.getByRole('radio', { name: /^schedule release$/i }))
    fireEvent.click(formScope.getByRole('button', { name: /^create event$/i }))

    const alert = await formScope.findByRole('alert')
    expect(alert.textContent).toMatch(/release/i)
    const releaseInput = formScope.getByLabelText(/^release date and time$/i)
    expect(releaseInput.getAttribute('aria-invalid')).toBe('true')
    expect(findApiCalls(fetchMock, '/api/events', 'POST')).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('5. release time equal to or later than event start blocks submission with accessible error', async () => {
  const startDate = futureUtcDate(14, 19, 30)
  const afterStartDate = new Date(startDate.getTime() + 60 * 60 * 1000)
  const localStart = toLocalDateTimeInputValue(startDate)
  const localAfterStart = toLocalDateTimeInputValue(afterStartDate)
  const fetchMock = mockAdminReleaseFetch()

  try {
    render(<App />)
    await signInAsAdmin()

    const formScope = await openCreateForm()
    fillCoreEventFields(formScope, {
      eventCode: 'EVT-BAD-REL',
      name: 'Late Release Jazz Night',
      venue: 'City Hall',
      category: 'music',
      startsAtLocal: localStart,
      ticketPrice: '299.00',
      seatsAvailable: '50',
    })

    fireEvent.click(formScope.getByRole('radio', { name: /^schedule release$/i }))

    const releaseInput = formScope.getByLabelText(/^release date and time$/i)
    fireEvent.change(releaseInput, { target: { value: localStart } })
    fireEvent.click(formScope.getByRole('button', { name: /^create event$/i }))

    const equalAlert = await formScope.findByRole('alert')
    expect(equalAlert.textContent).toMatch(/earlier|before/i)
    expect(releaseInput.getAttribute('aria-invalid')).toBe('true')
    expect(findApiCalls(fetchMock, '/api/events', 'POST')).toHaveLength(0)

    fireEvent.change(releaseInput, { target: { value: localAfterStart } })
    fireEvent.click(formScope.getByRole('button', { name: /^create event$/i }))

    const afterAlert = await formScope.findByRole('alert')
    expect(afterAlert.textContent).toMatch(/earlier|before/i)
    expect(releaseInput.getAttribute('aria-invalid')).toBe('true')
    expect(findApiCalls(fetchMock, '/api/events', 'POST')).toHaveLength(0)
  } finally {
    fetchMock.mockRestore()
  }
})

test('6. admin event listing requests expanded release information with include_release=true', async () => {
  const accessToken = 'fictional-admin-include-release-token'
  const fetchMock = mockAdminReleaseFetch({
    accessToken,
    initialEvents: [
      {
        id: 42,
        event_code: 'EVT-HYD-42',
        name: 'Hyderabad Jazz Night',
        venue: 'City Hall',
        category: 'music',
        starts_at: futureUtcDate(14, 19, 30).toISOString(),
        ticket_price: '249.50',
        seats_available: 17,
        booking_opens_at: null,
        release_status: 'released',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    await within(adminSection).findByText('Hyderabad Jazz Night')

    const eventGetCalls = findApiCalls(fetchMock, '/api/events', 'GET')
    expect(eventGetCalls.length).toBeGreaterThanOrEqual(1)
    for (const call of eventGetCalls) {
      expect(getCallHeaders(call).get('authorization')).toBe(`Bearer ${accessToken}`)
      const [, rawQuery = ''] = getRequestUrl(call[0]).split('?')
      expect(new URLSearchParams(rawQuery).get('include_release')).toBe('true')
    }
  } finally {
    fetchMock.mockRestore()
  }
})

test('7. scheduled event cards display a Scheduled badge and formatted release date and time', async () => {
  const releaseIso = futureUtcDate(5, 11, 30).toISOString()
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 51,
        event_code: 'EVT-SCH-51',
        name: 'Golconda Night Lights',
        venue: 'Golconda Amphitheater',
        category: 'concert',
        starts_at: futureUtcDate(15, 19, 30).toISOString(),
        ticket_price: '599.00',
        seats_available: 40,
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    const eventName = await within(adminSection).findByText('Golconda Night Lights')
    const card = eventName.closest<HTMLElement>('li, article, tr') ?? adminSection

    expect(within(card).getByText(/^scheduled$/i)).toBeTruthy()
    expect(within(card).queryByText(/^booking open$/i)).toBeNull()
    expect(within(card).getByText(formatLocalDateTime(releaseIso))).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('8. released event cards display Booking open with seats available and Sold out with zero seats', async () => {
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 61,
        event_code: 'EVT-OPEN-61',
        name: 'Banjara Acoustic Evening',
        venue: 'Banjara Pavilion',
        category: 'music',
        starts_at: futureUtcDate(10, 19, 0).toISOString(),
        ticket_price: '350.00',
        seats_available: 15,
        booking_opens_at: null,
        release_status: 'released',
      },
      {
        id: 62,
        event_code: 'EVT-FULL-62',
        name: 'Full House Standup',
        venue: 'Comedy Theatre',
        category: 'comedy',
        starts_at: futureUtcDate(12, 20, 0).toISOString(),
        ticket_price: '499.00',
        seats_available: 0,
        booking_opens_at: null,
        release_status: 'released',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()

    const openName = await within(adminSection).findByText('Banjara Acoustic Evening')
    const openCard = openName.closest<HTMLElement>('li, article, tr') ?? adminSection
    expect(within(openCard).getByText(/^booking open$/i)).toBeTruthy()
    expect(within(openCard).queryByText(/^scheduled$/i)).toBeNull()

    const soldOutName = await within(adminSection).findByText('Full House Standup')
    const soldOutCard = soldOutName.closest<HTMLElement>('li, article, tr') ?? adminSection
    expect(within(soldOutCard).getByText(/^sold out$/i)).toBeTruthy()
    expect(within(soldOutCard).queryByText(/^booking open$/i)).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

test('9. editing a scheduled event prefills the matching local release date and time', async () => {
  const releaseIso = futureUtcDate(6, 10, 45).toISOString()
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 71,
        event_code: 'EVT-PREFILL-71',
        name: 'Charminar Folk Gala',
        venue: 'Old City Courtyard',
        category: 'music',
        starts_at: futureUtcDate(14, 19, 0).toISOString(),
        ticket_price: '399.00',
        seats_available: 30,
        booking_opens_at: releaseIso,
        release_status: 'scheduled',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    const formScope = await openEditFormForEvent(adminSection, 'Charminar Folk Gala')

    const releaseImmediately = formScope.getByRole('radio', {
      name: /^release immediately$/i,
    }) as HTMLInputElement
    const scheduleRelease = formScope.getByRole('radio', {
      name: /^schedule release$/i,
    }) as HTMLInputElement
    expect(releaseImmediately.checked).toBe(false)
    expect(scheduleRelease.checked).toBe(true)

    const releaseInput = formScope.getByLabelText(/^release date and time$/i) as HTMLInputElement
    expect(releaseInput.value).toBe(toLocalDateTimeInputValue(releaseIso))
  } finally {
    fetchMock.mockRestore()
  }
})

test('10. editing unrelated fields preserves the existing release schedule and sub-minute timestamp precision', async () => {
  const nextYear = new Date().getUTCFullYear() + 1
  const highPrecisionRelease = `${nextYear}-06-10T10:30:45.123456+00:00`
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 72,
        event_code: 'EVT-PREC-72',
        name: 'Sufi Night Live',
        venue: 'City Hall',
        category: 'music',
        starts_at: `${nextYear}-06-15T14:00:00+00:00`,
        ticket_price: '450.00',
        seats_available: 25,
        booking_opens_at: highPrecisionRelease,
        release_status: 'scheduled',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    const formScope = await openEditFormForEvent(adminSection, 'Sufi Night Live')

    fireEvent.change(formScope.getByLabelText(/^venue$/i), {
      target: { value: 'Jubilee Amphitheater' },
    })
    fireEvent.click(formScope.getByRole('button', { name: /^save changes$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/72', 'PUT')).toHaveLength(1)
    })

    const putCall = findApiCalls(fetchMock, '/api/events/72', 'PUT')[0]
    const parsedBody = JSON.parse(String(putCall[1]?.body)) as Record<string, unknown>
    expect(parsedBody.venue).toBe('Jubilee Amphitheater')

    if (Object.prototype.hasOwnProperty.call(parsedBody, 'booking_opens_at')) {
      expect(parsedBody.booking_opens_at).toBe(highPrecisionRelease)
    }

    const updatedCard = (await within(adminSection).findByText('Sufi Night Live')).closest<HTMLElement>(
      'li, article, tr',
    )
    expect(updatedCard).not.toBeNull()
    expect(within(updatedCard!).getByText(/^scheduled$/i)).toBeTruthy()
    expect(within(updatedCard!).getByText(formatLocalDateTime(highPrecisionRelease))).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})

test('11. changing the scheduled release timestamp submits the revised UTC value', async () => {
  const initialReleaseIso = futureUtcDate(5, 10, 0).toISOString()
  const revisedLocalRelease = toLocalDateTimeInputValue(futureUtcDate(8, 16, 15))
  const revisedReleaseIso = new Date(revisedLocalRelease).toISOString()
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 73,
        event_code: 'EVT-RESCHED-73',
        name: 'Indie Rock Showcase',
        venue: 'Arena One',
        category: 'concert',
        starts_at: futureUtcDate(15, 19, 30).toISOString(),
        ticket_price: '599.00',
        seats_available: 40,
        booking_opens_at: initialReleaseIso,
        release_status: 'scheduled',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    const formScope = await openEditFormForEvent(adminSection, 'Indie Rock Showcase')

    fireEvent.change(formScope.getByLabelText(/^release date and time$/i), {
      target: { value: revisedLocalRelease },
    })
    fireEvent.click(formScope.getByRole('button', { name: /^save changes$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/73', 'PUT')).toHaveLength(1)
    })

    const putCall = findApiCalls(fetchMock, '/api/events/73', 'PUT')[0]
    const parsedBody = JSON.parse(String(putCall[1]?.body)) as { booking_opens_at?: unknown }
    expect(typeof parsedBody.booking_opens_at).toBe('string')
    expect(String(parsedBody.booking_opens_at)).toMatch(/(?:Z|\+00:00)$/i)
    expect(new Date(String(parsedBody.booking_opens_at)).getTime()).toBe(
      new Date(revisedLocalRelease).getTime(),
    )

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events', 'GET').length).toBeGreaterThanOrEqual(2)
      const updatedCard = within(adminSection)
        .getByText('Indie Rock Showcase')
        .closest<HTMLElement>('li, article, tr')
      expect(updatedCard).not.toBeNull()
      expect(within(updatedCard!).getByText(formatLocalDateTime(revisedReleaseIso))).toBeTruthy()
      expect(within(updatedCard!).queryByText(formatLocalDateTime(initialReleaseIso))).toBeNull()
    })
  } finally {
    fetchMock.mockRestore()
  }
})

test('12. switching a scheduled event to immediate release sends explicit booking_opens_at: null', async () => {
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 74,
        event_code: 'EVT-UNLOCK-74',
        name: 'Midnight Comedy Gala',
        venue: 'Heart Cup Coffee',
        category: 'comedy',
        starts_at: futureUtcDate(14, 21, 0).toISOString(),
        ticket_price: '349.00',
        seats_available: 20,
        booking_opens_at: futureUtcDate(4, 12, 0).toISOString(),
        release_status: 'scheduled',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    const formScope = await openEditFormForEvent(adminSection, 'Midnight Comedy Gala')

    fireEvent.click(formScope.getByRole('radio', { name: /^release immediately$/i }))
    expect(formScope.queryByLabelText(/^release date and time$/i)).toBeNull()

    fireEvent.click(formScope.getByRole('button', { name: /^save changes$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/74', 'PUT')).toHaveLength(1)
    })

    const putCall = findApiCalls(fetchMock, '/api/events/74', 'PUT')[0]
    const parsedBody = JSON.parse(String(putCall[1]?.body)) as Record<string, unknown>
    expect(Object.prototype.hasOwnProperty.call(parsedBody, 'booking_opens_at')).toBe(true)
    expect(parsedBody.booking_opens_at).toBeNull()

    await waitFor(() => {
      const updatedCard = within(adminSection)
        .getByText('Midnight Comedy Gala')
        .closest<HTMLElement>('li, article, tr')
      expect(updatedCard).not.toBeNull()
      expect(within(updatedCard!).getByText(/^booking open$/i)).toBeTruthy()
      expect(within(updatedCard!).queryByText(/^scheduled$/i)).toBeNull()
    })
  } finally {
    fetchMock.mockRestore()
  }
})

test('13. backend HTTP 409 release conflict shows a helpful error message and preserves entered form values', async () => {
  const revisedLocalRelease = toLocalDateTimeInputValue(futureUtcDate(5, 11, 0))
  const fetchMock = mockAdminReleaseFetch({
    putConflictDetail: 'Cannot schedule a future release for an event with confirmed bookings',
    initialEvents: [
      {
        id: 75,
        event_code: 'EVT-CONF-75',
        name: 'Booked Jazz Session',
        venue: 'City Hall',
        category: 'music',
        starts_at: futureUtcDate(14, 19, 30).toISOString(),
        ticket_price: '249.50',
        seats_available: 12,
        booking_opens_at: null,
        release_status: 'released',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()
    const formScope = await openEditFormForEvent(adminSection, 'Booked Jazz Session')

    fireEvent.change(formScope.getByLabelText(/^venue$/i), {
      target: { value: 'Preserved Venue Name' },
    })
    fireEvent.click(formScope.getByRole('radio', { name: /^schedule release$/i }))
    fireEvent.change(formScope.getByLabelText(/^release date and time$/i), {
      target: { value: revisedLocalRelease },
    })
    fireEvent.click(formScope.getByRole('button', { name: /^save changes$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/75', 'PUT')).toHaveLength(1)
    })

    const alert = await formScope.findByRole('alert')
    expect(alert.textContent).toMatch(/confirmed bookings|cannot schedule/i)
    expect(alert.textContent).not.toMatch(/different event code/i)

    expect(
      (formScope.getByLabelText(/^venue$/i) as HTMLInputElement).value,
    ).toBe('Preserved Venue Name')
    expect(
      (formScope.getByRole('radio', { name: /^schedule release$/i }) as HTMLInputElement).checked,
    ).toBe(true)
    expect(
      (formScope.getByLabelText(/^release date and time$/i) as HTMLInputElement).value,
    ).toBe(revisedLocalRelease)
  } finally {
    fetchMock.mockRestore()
  }
})

test('14. customers cannot access admin scheduling controls', async () => {
  const fetchMock = mockAdminReleaseFetch({
    role: 'user',
    email: 'customer@example.com',
    initialEvents: [
      {
        id: 81,
        event_code: 'EVT-CUST-81',
        name: 'Upcoming Scheduled Show',
        venue: 'Main Arena',
        category: 'concert',
        starts_at: futureUtcDate(14, 19, 30).toISOString(),
        ticket_price: '999.00',
        seats_available: 25,
        booking_opens_at: futureUtcDate(5, 10, 0).toISOString(),
        release_status: 'scheduled',
      },
    ],
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'customer@example.com' },
    })
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'correct-horse-battery-staple' },
    })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^upcoming events$/i })
    await screen.findByText('Upcoming Scheduled Show')

    expect(screen.queryByRole('heading', { name: /^event management$/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /^create event$/i })).toBeNull()
    expect(screen.queryByRole('radio', { name: /^release immediately$/i })).toBeNull()
    expect(screen.queryByRole('radio', { name: /^schedule release$/i })).toBeNull()
    expect(screen.queryByLabelText(/^release date and time$/i)).toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

test('15. existing admin create, edit, add seats, and delete workflows remain intact', async () => {
  const localStart = toLocalDateTimeInputValue(futureUtcDate(14, 19, 30))
  const fetchMock = mockAdminReleaseFetch({
    initialEvents: [
      {
        id: 91,
        event_code: 'EVT-KEEP-91',
        name: 'Preserved Neighbor Event',
        venue: 'Tech Park Stage',
        category: 'tech',
        starts_at: futureUtcDate(20, 17, 0).toISOString(),
        ticket_price: '149.00',
        seats_available: 12,
        booking_opens_at: null,
        release_status: 'released',
      },
    ],
  })

  try {
    render(<App />)
    const adminSection = await signInAsAdmin()

    const createScope = await openCreateForm()
    fillCoreEventFields(createScope, {
      eventCode: 'EVT-FLOW-101',
      name: 'Complete Flow Symphony',
      venue: 'Palace Grounds',
      category: 'music',
      startsAtLocal: localStart,
      ticketPrice: '499.50',
      seatsAvailable: '10',
    })
    fireEvent.click(createScope.getByRole('button', { name: /^create event$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events', 'POST')).toHaveLength(1)
    })
    await within(adminSection).findByText('Complete Flow Symphony')

    const editScope = await openEditFormForEvent(adminSection, 'Complete Flow Symphony')
    fireEvent.change(editScope.getByLabelText(/^venue$/i), {
      target: { value: 'Auditorium Two' },
    })
    fireEvent.click(editScope.getByRole('button', { name: /^save changes$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/101', 'PUT')).toHaveLength(1)
    })
    await within(adminSection).findByText(/Auditorium Two/)

    const editedCard = within(adminSection)
      .getByText('Complete Flow Symphony')
      .closest<HTMLElement>('li, article, tr')
    expect(editedCard).not.toBeNull()
    fireEvent.click(within(editedCard!).getByRole('button', { name: /^add seats$/i }))

    const seatsInput = await screen.findByLabelText(/^additional seats$/i)
    const addSeatsForm = seatsInput.closest('form')
    expect(addSeatsForm).not.toBeNull()
    fireEvent.change(seatsInput, { target: { value: '5' } })
    fireEvent.click(
      within(addSeatsForm!).getByRole('button', {
        name: /^(?:add seats|confirm|save(?: seats)?|submit)$/i,
      }),
    )

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/101/add-seats', 'POST')).toHaveLength(1)
    })
    await waitFor(() => {
      const updatedCard = within(adminSection)
        .getByText('Complete Flow Symphony')
        .closest<HTMLElement>('li, article, tr')
      expect(updatedCard).not.toBeNull()
      expect(within(updatedCard!).getByText(/15\s+seats?\s+available/i)).toBeTruthy()
    })

    const deletableCard = within(adminSection)
      .getByText('Complete Flow Symphony')
      .closest<HTMLElement>('li, article, tr')
    expect(deletableCard).not.toBeNull()
    fireEvent.click(within(deletableCard!).getByRole('button', { name: /^delete$/i }))

    const deleteDialog = await screen.findByRole('dialog')
    fireEvent.click(within(deleteDialog).getByRole('button', { name: /^confirm deletion$/i }))

    await waitFor(() => {
      expect(findApiCalls(fetchMock, '/api/events/101', 'DELETE')).toHaveLength(1)
    })
    await waitFor(() => {
      expect(within(adminSection).queryByText('Complete Flow Symphony')).toBeNull()
    })
    expect(within(adminSection).getByText('Preserved Neighbor Event')).toBeTruthy()
  } finally {
    fetchMock.mockRestore()
  }
})
