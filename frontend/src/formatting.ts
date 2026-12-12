export function formatLocalDateTime(isoDateTime: string): string {
  const parsed = new Date(isoDateTime)
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime
  }

  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(parsed)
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

