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

