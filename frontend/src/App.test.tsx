import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import App from './App'

afterEach(cleanup)

test('renders the Event Ticket Booking heading', () => {
  render(<App />)

  expect(screen.getByRole('heading', { name: 'Event Ticket Booking', level: 1 })).toBeTruthy()
})
