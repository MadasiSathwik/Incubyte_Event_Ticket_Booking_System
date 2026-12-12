import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

test('toggles sign-in password visibility accessibly without submitting and resets across form switches', () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
    async () => new Response(null, { status: 500 }),
  )

  try {
    render(<App />)

    const passwordInput = screen.getByLabelText(/^password$/i) as HTMLInputElement
    expect(passwordInput.type).toBe('password')

    fireEvent.change(passwordInput, { target: { value: 'velvet-encore-passphrase' } })

    const showToggle = screen.getByRole('button', { name: /^show password$/i })
    expect(showToggle.getAttribute('aria-pressed')).toBe('false')
    expect(showToggle.getAttribute('aria-controls')).toBe(passwordInput.id)

    fireEvent.click(showToggle)

    expect(passwordInput.type).toBe('text')
    expect(passwordInput.value).toBe('velvet-encore-passphrase')
    const hideToggle = screen.getByRole('button', { name: /^hide password$/i })
    expect(hideToggle.getAttribute('aria-pressed')).toBe('true')
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.click(hideToggle)
    expect(passwordInput.type).toBe('password')
    expect(screen.getByRole('button', { name: /^show password$/i }).getAttribute('aria-pressed')).toBe(
      'false',
    )

    fireEvent.click(screen.getByRole('button', { name: /^show password$/i }))
    expect(passwordInput.type).toBe('text')

    fireEvent.click(screen.getByRole('button', { name: /^create account$/i }))

    expect(screen.getByRole('heading', { name: 'Event Ticket Booking', level: 1 })).toBeTruthy()
    const registerForm = screen.getByRole('form', { name: /^create account$/i })
    const registerPassword = within(registerForm).getByLabelText(/^password$/i) as HTMLInputElement
    expect(registerPassword.type).toBe('password')
    expect(
      within(registerForm)
        .getByRole('button', { name: /^show password$/i })
        .getAttribute('aria-pressed'),
    ).toBe('false')
    expect(fetchMock).not.toHaveBeenCalled()
  } finally {
    fetchMock.mockRestore()
  }
})

test('toggles registration password visibility and returns to masked sign-in panel', () => {
  render(<App />)

  fireEvent.click(screen.getByRole('button', { name: /^create account$/i }))

  const registerForm = screen.getByRole('form', { name: /^create account$/i })
  const registerScope = within(registerForm)
  const registerPassword = registerScope.getByLabelText(/^password$/i) as HTMLInputElement

  expect(registerPassword.type).toBe('password')
  expect(registerPassword.autocomplete).toBe('new-password')

  fireEvent.click(registerScope.getByRole('button', { name: /^show password$/i }))
  expect(registerPassword.type).toBe('text')
  expect(
    registerScope.getByRole('button', { name: /^hide password$/i }).getAttribute('aria-pressed'),
  ).toBe('true')

  fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }))

  expect(screen.getByRole('heading', { name: /sign in to your account/i })).toBeTruthy()
  const signInPassword = screen.getByLabelText(/^password$/i) as HTMLInputElement
  expect(signInPassword.type).toBe('password')
  expect(signInPassword.autocomplete).toBe('current-password')
})


test('authentication screen reuses shared ticket brand logo and accurate discovery copy without digital entry claims', () => {
  render(<App />)

  const logo = screen.getByTestId('ticket-brand-logo')
  expect(logo.querySelector('svg')).not.toBeNull()
  expect(screen.queryByText(/verified digital entry/i)).toBeNull()
  expect(screen.getByText(/discover upcoming live events/i)).toBeTruthy()
})
