import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
