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
