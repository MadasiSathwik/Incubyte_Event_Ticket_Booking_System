import { type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react'
import { getCustomerEventAvailability } from './eventAvailability'
import type { UpcomingEvent } from './UpcomingEventsDashboard'

const MAX_TIMEOUT_MS = 2_147_483_647
const ONE_DAY_MS = 24 * 60 * 60 * 1000
const ONE_MINUTE_MS = 60 * 1000
const OVERDUE_BACKOFF_DELAYS_MS = [5_000, 15_000, 60_000, 180_000, 300_000] as const
const VISIBILITY_DEDUPE_MS = 250

interface UseCustomerReleaseSyncOptions {
  events: UpcomingEvent[]
  isActive: boolean
  isFetchInFlightRef: MutableRefObject<boolean>
  fetchSettledCount: number
  userActionGeneration: number
  onRefreshAvailability: () => void
}

function collectReleaseTargets(events: UpcomingEvent[], nowMs: number) {
  let earliestFutureMs: number | null = null
  let hasOverdueScheduled = false

  for (const event of events) {
    const availability = getCustomerEventAvailability(event, nowMs)
    if (!availability.isScheduled || availability.isStarted || availability.bookingOpensAtMs === null) {
      continue
    }

    if (availability.bookingOpensAtMs <= nowMs) {
      hasOverdueScheduled = true
    } else if (earliestFutureMs === null || availability.bookingOpensAtMs < earliestFutureMs) {
      earliestFutureMs = availability.bookingOpensAtMs
    }
  }

  return { earliestFutureMs, hasOverdueScheduled }
}

function scheduleCappedTimeout(delayMs: number, callback: () => void): () => void {
  const clampedDelay = Math.max(1, Math.min(delayMs, MAX_TIMEOUT_MS))
  const timerId = window.setTimeout(callback, clampedDelay)
  return () => {
    window.clearTimeout(timerId)
  }
}

/**
 * Coordinates live local countdown display ticks, coalesced release-instant refreshes,
 * bounded backoff for clock-skew delays, tab visibility rechecks, and timer cleanup.
 */
export function useCustomerReleaseSync({
  events,
  isActive,
  isFetchInFlightRef,
  fetchSettledCount,
  userActionGeneration,
  onRefreshAvailability,
}: UseCustomerReleaseSyncOptions): {
  nowMs: number
  syncClockNow: () => number
} {
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [rolloverTick, setRolloverTick] = useState(0)
  const overdueAttemptRef = useRef(0)
  const lastVisibilityRefreshMsRef = useRef(0)

  const syncClockNow = useCallback(() => {
    const current = Date.now()
    setNowMs(current)
    return current
  }, [])

  useEffect(() => {
    overdueAttemptRef.current = 0
    lastVisibilityRefreshMsRef.current = 0
    setNowMs(Date.now())
  }, [userActionGeneration])

  // Countdown tick effect: updates displayed countdowns without triggering network traffic.
  const isDocumentHidden =
    typeof document !== 'undefined' && document.visibilityState === 'hidden'
  const { earliestFutureMs: renderEarliestFutureMs } =
    isActive && events.length > 0 ? collectReleaseTargets(events, nowMs) : { earliestFutureMs: null }
  const isSubDayCountdown =
    renderEarliestFutureMs !== null && renderEarliestFutureMs - nowMs <= ONE_DAY_MS
  const countdownScheduleKey =
    !isActive || isDocumentHidden || renderEarliestFutureMs === null
      ? 'idle'
      : isSubDayCountdown
        ? 'subday'
        : `minute-${Math.floor(nowMs / ONE_MINUTE_MS)}`

  useEffect(() => {
    if (!isActive || events.length === 0) {
      return
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return
    }

    const currentNow = Date.now()
    const { earliestFutureMs } = collectReleaseTargets(events, currentNow)
    if (earliestFutureMs === null) {
      return
    }

    const remainingMs = earliestFutureMs - currentNow
    if (remainingMs <= ONE_DAY_MS) {
      const intervalId = window.setInterval(() => {
        setNowMs(Date.now())
      }, 1_000)

      return () => {
        window.clearInterval(intervalId)
      }
    }

    const timeUntilSubDay = remainingMs - ONE_DAY_MS
    const msIntoMinute = currentNow % ONE_MINUTE_MS
    const stepToNextMinute = msIntoMinute === 0 ? ONE_MINUTE_MS : ONE_MINUTE_MS - msIntoMinute
    const delayMs = Math.min(timeUntilSubDay, stepToNextMinute, MAX_TIMEOUT_MS)

    return scheduleCappedTimeout(delayMs, () => {
      setNowMs(Date.now())
    })
  }, [countdownScheduleKey, events, isActive])

  // Coordinated release-refresh timer effect (independent of 1s countdown ticks).
  useEffect(() => {
    if (!isActive || events.length === 0 || isFetchInFlightRef.current) {
      return
    }

    const currentNow = Date.now()
    const { earliestFutureMs, hasOverdueScheduled } = collectReleaseTargets(events, currentNow)

    const scheduleFutureReleaseCheck = (targetMs: number) =>
      scheduleCappedTimeout(targetMs - currentNow, () => {
        const firedNow = Date.now()
        setNowMs(firedNow)
        if (firedNow < targetMs) {
          // Handle 32-bit timer cap or early wakeup for distant release timestamps.
          setRolloverTick((prev) => prev + 1)
          return
        }
        if (!isFetchInFlightRef.current) {
          overdueAttemptRef.current = 0
          onRefreshAvailability()
        }
      })

    if (!hasOverdueScheduled) {
      overdueAttemptRef.current = 0
      return earliestFutureMs !== null ? scheduleFutureReleaseCheck(earliestFutureMs) : undefined
    }

    const retryIndex = overdueAttemptRef.current
    if (retryIndex >= OVERDUE_BACKOFF_DELAYS_MS.length) {
      return earliestFutureMs !== null ? scheduleFutureReleaseCheck(earliestFutureMs) : undefined
    }

    const backoffDelay = OVERDUE_BACKOFF_DELAYS_MS[retryIndex]
    if (earliestFutureMs !== null && earliestFutureMs - currentNow < backoffDelay) {
      return scheduleFutureReleaseCheck(earliestFutureMs)
    }

    return scheduleCappedTimeout(backoffDelay, () => {
      setNowMs(Date.now())
      if (!isFetchInFlightRef.current) {
        overdueAttemptRef.current += 1
        onRefreshAvailability()
      }
    })
  }, [events, fetchSettledCount, isActive, isFetchInFlightRef, onRefreshAvailability, rolloverTick])

  // Recheck overdue release availability when customer returns to a visible/focused tab.
  useEffect(() => {
    if (!isActive) {
      return
    }

    function handleVisibilityOrFocus() {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return
      }

      const currentNow = Date.now()
      setNowMs(currentNow)

      const { hasOverdueScheduled } = collectReleaseTargets(events, currentNow)
      if (!hasOverdueScheduled || isFetchInFlightRef.current) {
        return
      }

      if (currentNow - lastVisibilityRefreshMsRef.current < VISIBILITY_DEDUPE_MS) {
        return
      }

      lastVisibilityRefreshMsRef.current = currentNow
      overdueAttemptRef.current = 0
      onRefreshAvailability()
    }

    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    window.addEventListener('focus', handleVisibilityOrFocus)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
      window.removeEventListener('focus', handleVisibilityOrFocus)
    }
  }, [events, isActive, isFetchInFlightRef, onRefreshAvailability])

  return { nowMs, syncClockNow }
}
