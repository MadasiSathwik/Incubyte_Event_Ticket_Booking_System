const localDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
})

export function formatLocalDateTime(isoDateTime: string): string {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime
  }

  return localDateTimeFormatter.format(parsed)
}

export function formatDecimalPrice(value: string | number): string {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (/^\d+\.\d{2}$/.test(trimmed)) {
      return trimmed
    }
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed.toFixed(2) : trimmed
  }

  return Number.isFinite(value) ? value.toFixed(2) : String(value)
}

/**
 * Formats a two-decimal monetary value using Indian digit grouping (e.g., 1,499.00, 1,25,000.00)
 * for INR UI display while leaving API decimal values unformatted.
 */
export function formatIndianDecimalPrice(value: string | number): string {
  const decimal = formatDecimalPrice(value)
  const match = /^(-?)(\d+)(\.\d{2})$/.exec(decimal)
  if (!match) {
    return decimal
  }

  const [, sign, integerDigits, fraction] = match
  if (integerDigits.length <= 3) {
    return `${sign}${integerDigits}${fraction}`
  }

  const trailingThree = integerDigits.slice(-3)
  const leadingDigits = integerDigits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${sign}${leadingDigits},${trailingThree}${fraction}`
}

/**
 * Parses a non-negative decimal price string or number into integer minor units (e.g., cents/paise)
 * to avoid binary floating-point rounding drift in monetary calculations.
 */
export function parseDecimalPriceToMinorUnits(value: string | number): bigint | null {
  const normalized = typeof value === 'string' ? value.trim() : formatDecimalPrice(value)
  const match = /^(\d+)(?:\.(\d+))?$/.exec(normalized)
  if (!match) {
    return null
  }

  const whole = BigInt(match[1])
  const rawFraction = match[2] ?? ''
  if (rawFraction.length > 2) {
    return null
  }

  const minor = BigInt(rawFraction.padEnd(2, '0'))
  return whole * 100n + minor
}

export function formatMinorUnitsToDecimal(minorUnits: bigint): string {
  const isNegative = minorUnits < 0n
  const absolute = isNegative ? -minorUnits : minorUnits
  const whole = absolute / 100n
  const minor = (absolute % 100n).toString().padStart(2, '0')
  return `${isNegative ? '-' : ''}${whole.toString()}.${minor}`
}

export function calculateBookingTotalDecimal(
  ticketPrice: string | number,
  quantity: number,
): string | null {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    return null
  }

  const unitPriceMinor = parseDecimalPriceToMinorUnits(ticketPrice)
  if (unitPriceMinor === null) {
    return null
  }

  return formatMinorUnitsToDecimal(unitPriceMinor * BigInt(quantity))
}

export function formatIsoToLocalDateTimeInput(isoDateTime: string): string {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return ''
  }

  const year = String(parsed.getFullYear()).padStart(4, '0')
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  const hours = String(parsed.getHours()).padStart(2, '0')
  const minutes = String(parsed.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day}T${hours}:${minutes}`
}

