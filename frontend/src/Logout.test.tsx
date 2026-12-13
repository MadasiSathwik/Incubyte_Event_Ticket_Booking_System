import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

type LogoutMockBehavior =
  | { kind: 'noContent' }
  | { kind: 'unauthorized' }
  | { kind: 'networkError' }

function mockLogoutSessionFetch(options: {
  accessToken: string
  email: string
  role: 'admin' | 'user'
  logoutBehavior: LogoutMockBehavior
}) {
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

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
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

    const [requestPathname, rawQuery = ''] = requestUrl.split('?')
    if (
      requestPathname === '/api/events' &&
      method === 'GET' &&
      (options.role === 'admin'
        ? new URLSearchParams(rawQuery).get('include_release') === 'true'
        : rawQuery === '')
    ) {
      return new Response(JSON.stringify([jazzEvent]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (requestUrl === '/api/auth/logout' && method === 'POST') {
      switch (options.logoutBehavior.kind) {
        case 'noContent':
          return new Response(null, { status: 204 })
        case 'unauthorized':
          return new Response(JSON.stringify({ detail: 'Authentication required' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          })
        case 'networkError':
          throw new TypeError('Failed to fetch')
      }
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })
  })
}

function findRequestCalls(
  fetchMock: ReturnType<typeof mockLogoutSessionFetch>,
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

function expectSignedOutScreenWithoutNavigation(email: string) {
  expect(screen.getByRole('button', { name: /^sign in$/i })).toBeTruthy()
  expect((screen.getByLabelText(/^password$/i) as HTMLInputElement).value).toBe('')

  expect(screen.queryByRole('navigation', { name: /account navigation/i })).toBeNull()
  expect(screen.queryByRole('button', { name: /^sign out$/i })).toBeNull()
  expect(screen.queryByRole('button', { name: /^upcoming events$/i })).toBeNull()
  expect(screen.queryByRole('button', { name: /^my bookings$/i })).toBeNull()
  expect(screen.queryByRole('button', { name: /^event management$/i })).toBeNull()
  expect(screen.queryByRole('button', { name: /^all bookings$/i })).toBeNull()
  expect(screen.queryByRole('heading', { name: /^upcoming events$/i })).toBeNull()
  expect(screen.queryByRole('heading', { name: /^event management$/i })).toBeNull()
  expect(screen.queryByText(email)).toBeNull()
  expect(screen.queryByText('Hyderabad Jazz Night')).toBeNull()
}

test('customer sign-out sends POST /api/auth/logout once with bearer token and returns to sign-in on 204', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-customer-logout-token'

  const fetchMock = mockLogoutSessionFetch({
    accessToken,
    email,
    role: 'user',
    logoutBehavior: { kind: 'noContent' },
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^upcoming events$/i })
    await screen.findByText('Hyderabad Jazz Night')

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/logout', 'POST')).toHaveLength(1)
    })

    const [, logoutOptions] = findRequestCalls(fetchMock, '/api/auth/logout', 'POST')[0]
    expect(new Headers(logoutOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await screen.findByRole('heading', { name: /sign in to your account/i })
    expectSignedOutScreenWithoutNavigation(email)
    expect(findRequestCalls(fetchMock, '/api/auth/logout', 'POST')).toHaveLength(1)
  } finally {
    fetchMock.mockRestore()
  }
})

test('admin sign-out sends POST /api/auth/logout once with bearer token and returns to sign-in on 204', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-admin-logout-token'

  const fetchMock = mockLogoutSessionFetch({
    accessToken,
    email,
    role: 'admin',
    logoutBehavior: { kind: 'noContent' },
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^event management$/i })
    await screen.findByText('Hyderabad Jazz Night')

    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/logout', 'POST')).toHaveLength(1)
    })

    const [, logoutOptions] = findRequestCalls(fetchMock, '/api/auth/logout', 'POST')[0]
    expect(new Headers(logoutOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await screen.findByRole('heading', { name: /sign in to your account/i })
    expectSignedOutScreenWithoutNavigation(email)
    expect(findRequestCalls(fetchMock, '/api/auth/logout', 'POST')).toHaveLength(1)
  } finally {
    fetchMock.mockRestore()
  }
})

test('401 response from POST /api/auth/logout clears the local session and returns to sign-in', async () => {
  const email = 'attendee@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-expired-logout-token'

  const fetchMock = mockLogoutSessionFetch({
    accessToken,
    email,
    role: 'user',
    logoutBehavior: { kind: 'unauthorized' },
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^upcoming events$/i })

    fireEvent.click(screen.getByRole('button', { name: /account menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/logout', 'POST')).toHaveLength(1)
    })

    const [, logoutOptions] = findRequestCalls(fetchMock, '/api/auth/logout', 'POST')[0]
    expect(new Headers(logoutOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await screen.findByRole('heading', { name: /sign in to your account/i })
    expectSignedOutScreenWithoutNavigation(email)
  } finally {
    fetchMock.mockRestore()
  }
})

test('network failure during POST /api/auth/logout clears sensitive local state and warns user', async () => {
  const email = 'admin@example.com'
  const password = 'correct-horse-battery-staple'
  const accessToken = 'fictional-network-error-logout-token'

  const fetchMock = mockLogoutSessionFetch({
    accessToken,
    email,
    role: 'admin',
    logoutBehavior: { kind: 'networkError' },
  })

  try {
    render(<App />)

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }))

    await screen.findByRole('heading', { name: /^event management$/i })
    await screen.findByText('Hyderabad Jazz Night')

    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }))

    await waitFor(() => {
      expect(findRequestCalls(fetchMock, '/api/auth/logout', 'POST')).toHaveLength(1)
    })

    const [, logoutOptions] = findRequestCalls(fetchMock, '/api/auth/logout', 'POST')[0]
    expect(new Headers(logoutOptions?.headers).get('authorization')).toBe(`Bearer ${accessToken}`)

    await screen.findByRole('heading', { name: /sign in to your account/i })
    expectSignedOutScreenWithoutNavigation(email)

    const notice = await screen.findByText(
      /(?:server[- ]side\s+)?logout.*could not be confirmed|could not confirm.*(?:server[- ]side\s+)?logout/i,
    )
    expect(notice.closest('[role="alert"], [role="status"]')).not.toBeNull()
  } finally {
    fetchMock.mockRestore()
  }
})

