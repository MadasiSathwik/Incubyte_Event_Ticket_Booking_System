import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AdminBookings from './AdminBookings'
import AdminPortal from './AdminPortal'
import AuthScreen, { type AuthMode } from './AuthScreen'
import CustomerHeader, { type CustomerView } from './CustomerHeader'
import MyBookings from './MyBookings'
import UpcomingEventsDashboard from './UpcomingEventsDashboard'
import { useBookingIdempotencyKey } from './bookingIdempotency'

type AdminView = 'events' | 'bookings'
type UserRole = 'admin' | 'user'

interface UserProfile {
  email: string
  role: UserRole
}

type ProfileLoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'loaded'; profile: UserProfile }
  | { status: 'error'; message: string }

interface LoginSuccessResponse {
  access_token?: unknown
  token_type?: unknown
}

interface RegisterSuccessResponse {
  email?: unknown
}

async function postAuthJson<T>(
  url: string,
  credentials: { email: string; password: string },
): Promise<{ response: Response; payload: T | null }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(credentials),
  })

  let payload: T | null = null
  try {
    payload = (await response.json()) as T
  } catch {
    payload = null
  }

  return { response, payload }
}

function isUserProfile(value: unknown): value is UserProfile {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.email === 'string' &&
    (candidate.role === 'admin' || candidate.role === 'user')
  )
}

export default function App() {
  const [mode, setMode] = useState<AuthMode>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [registerEmail, setRegisterEmail] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null)
  const [registerError, setRegisterError] = useState<string | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null)
  const [profileState, setProfileState] = useState<ProfileLoadState>({ status: 'idle' })
  const [profileAttempt, setProfileAttempt] = useState(0)
  const [customerView, setCustomerView] = useState<CustomerView>('events')
  const [adminView, setAdminView] = useState<AdminView>('events')
  const [sessionEpoch, setSessionEpoch] = useState(0)
  const submitInFlightRef = useRef(false)
  const signOutInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const profileRequestIdRef = useRef(0)
  const sessionEpochRef = useRef(0)

  const bookingSessionKey = accessToken !== null ? `session-${sessionEpoch}` : ''
  const {
    getOrCreateIdempotencyKey,
    getPendingPurchase,
    clearIdempotencyKey: clearPendingBookingKey,
  } = useBookingIdempotencyKey(bookingSessionKey)

  const bookingIdempotency = useMemo(
    () => ({
      getOrCreateIdempotencyKey,
      getPendingPurchase,
      clearIdempotencyKey: clearPendingBookingKey,
    }),
    [getOrCreateIdempotencyKey, getPendingPurchase, clearPendingBookingKey],
  )

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  function openCreateAccount() {
    if (submitInFlightRef.current) {
      return
    }

    setErrorMessage(null)
    setNoticeMessage(null)
    setRegisterError(null)
    setPassword('')
    setRegisterEmail('')
    setRegisterPassword('')
    setMode('register')
  }

  function switchToSignIn(prefillEmail?: string) {
    if (submitInFlightRef.current) {
      return
    }

    if (prefillEmail !== undefined) {
      setEmail(prefillEmail)
    }

    setPassword('')
    setRegisterPassword('')
    setErrorMessage(null)
    setNoticeMessage(null)
    setRegisterError(null)
    setMode('signIn')
  }

  async function handleSignInSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (submitInFlightRef.current) {
      return
    }

    submitInFlightRef.current = true
    setIsSubmitting(true)
    setErrorMessage(null)
    setNoticeMessage(null)

    const submittedEmail = email
    const submittedPassword = password

    try {
      const { response, payload } = await postAuthJson<LoginSuccessResponse>('/api/auth/login', {
        email: submittedEmail,
        password: submittedPassword,
      })

      if (response.status === 401) {
        setAccessToken(null)
        setSignedInEmail(null)
        setErrorMessage('Invalid email or password')
        return
      }

      if (!response.ok) {
        setAccessToken(null)
        setSignedInEmail(null)
        setErrorMessage('Sign-in failed. Please try again.')
        return
      }

      if (typeof payload?.access_token !== 'string' || payload.access_token.length === 0) {
        setAccessToken(null)
        setSignedInEmail(null)
        setErrorMessage('Unexpected response from sign-in service. Please try again.')
        return
      }

      sessionEpochRef.current += 1
      setSessionEpoch(sessionEpochRef.current)
      clearPendingBookingKey()
      setProfileState({ status: 'loading' })
      setProfileAttempt(0)
      setCustomerView('events')
      setAdminView('events')
      setAccessToken(payload.access_token)
      setSignedInEmail(submittedEmail)
      setPassword('')
    } catch {
      setErrorMessage('Unable to reach the sign-in service. Check your connection and try again.')
    } finally {
      submitInFlightRef.current = false
      setIsSubmitting(false)
    }
  }

  async function handleRegisterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (submitInFlightRef.current) {
      return
    }

    submitInFlightRef.current = true
    setIsSubmitting(true)
    setRegisterError(null)

    const submittedEmail = registerEmail
    const submittedPassword = registerPassword

    try {
      const { response, payload } = await postAuthJson<RegisterSuccessResponse>(
        '/api/auth/register',
        {
          email: submittedEmail,
          password: submittedPassword,
        },
      )

      if (response.status === 409) {
        setRegisterError(
          'An account with this email already exists. Select Sign in below to continue.',
        )
        return
      }

      if (response.status !== 201 && !response.ok) {
        setRegisterError('Account creation failed. Please try again.')
        return
      }

      const registeredEmail =
        typeof payload?.email === 'string' && payload.email.length > 0
          ? payload.email
          : submittedEmail

      setAccessToken(null)
      setSignedInEmail(null)
      setEmail(registeredEmail)
      setPassword('')
      setRegisterPassword('')
      setErrorMessage(null)
      setNoticeMessage('Account created. Sign in to continue.')
      setMode('signIn')
    } catch {
      setRegisterError(
        'Unable to reach the registration service. Check your connection and try again.',
      )
    } finally {
      submitInFlightRef.current = false
      setIsSubmitting(false)
    }
  }

  const clearSession = useCallback(
    (options?: { error?: string; notice?: string }) => {
      sessionEpochRef.current += 1
      setSessionEpoch(sessionEpochRef.current)
      clearPendingBookingKey()
      profileRequestIdRef.current += 1
      setAccessToken(null)
      setSignedInEmail(null)
      setProfileState({ status: 'idle' })
      setProfileAttempt(0)
      setCustomerView('events')
      setAdminView('events')
      setPassword('')
      setRegisterPassword('')
      setErrorMessage(options?.error ?? null)
      setNoticeMessage(options?.notice ?? null)
      setRegisterError(null)
      setMode('signIn')
    },
    [clearPendingBookingKey],
  )

  const handleUnauthorized = useCallback(() => {
    clearSession({ error: 'Your session expired. Please sign in again.' })
  }, [clearSession])

  const handleSignOut = useCallback(async () => {
    if (signOutInFlightRef.current || accessToken === null) {
      return
    }

    const logoutEpoch = sessionEpochRef.current
    const tokenToRevoke = accessToken
    signOutInFlightRef.current = true
    setIsSigningOut(true)

    let logoutWarning: string | undefined

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenToRevoke}`,
        },
      })

      if (response.status !== 204 && response.status !== 401 && !response.ok) {
        logoutWarning = 'Signed out locally, but server-side logout could not be confirmed.'
      }
    } catch {
      logoutWarning = 'Signed out locally, but server-side logout could not be confirmed.'
    } finally {
      signOutInFlightRef.current = false
      if (isMountedRef.current) {
        setIsSigningOut(false)
      }
    }

    if (!isMountedRef.current || sessionEpochRef.current !== logoutEpoch) {
      return
    }

    clearSession(logoutWarning !== undefined ? { error: logoutWarning } : undefined)
  }, [accessToken, clearSession])

  function handleRetryProfile() {
    setProfileAttempt((prev) => prev + 1)
  }

  useEffect(() => {
    if (accessToken === null) {
      setProfileState({ status: 'idle' })
      return
    }

    const controller = new AbortController()
    const requestId = profileRequestIdRef.current + 1
    profileRequestIdRef.current = requestId
    let active = true

    const isCurrentProfileRequest = () =>
      active && !controller.signal.aborted && profileRequestIdRef.current === requestId

    setProfileState({ status: 'loading' })

    async function loadUserProfile() {
      try {
        const response = await fetch('/api/auth/me', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          signal: controller.signal,
        })

        if (!isCurrentProfileRequest()) {
          return
        }

        if (response.status === 401) {
          handleUnauthorized()
          return
        }

        if (!response.ok) {
          setProfileState({
            status: 'error',
            message: 'Unable to verify your account role. Please try again or sign out.',
          })
          return
        }

        let payload: unknown = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }

        if (!isCurrentProfileRequest()) {
          return
        }

        if (!isUserProfile(payload)) {
          setProfileState({
            status: 'error',
            message: 'Received an unexpected account profile response. Please try again.',
          })
          return
        }

        setProfileState({ status: 'loaded', profile: payload })
      } catch {
        if (!isCurrentProfileRequest()) {
          return
        }
        setProfileState({
          status: 'error',
          message: 'Unable to reach the account service. Check your connection and try again.',
        })
      }
    }

    void loadUserProfile()

    return () => {
      active = false
      controller.abort()
    }
  }, [accessToken, profileAttempt, handleUnauthorized])

  const navButtonClass = (isActive: boolean) =>
    `rounded-lg px-3.5 py-1.5 text-xs font-semibold tracking-wide uppercase transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0b09] ${
      isActive
        ? 'bg-amber-400 text-[#090807]'
        : 'border border-amber-500/35 bg-transparent text-amber-200 hover:border-amber-400 hover:bg-amber-400/10'
    }`

  if (accessToken !== null) {
    const resolvedProfile = profileState.status === 'loaded' ? profileState.profile : null
    const isAdmin = resolvedProfile?.role === 'admin'
    const isCustomer = resolvedProfile?.role === 'user'
    const displayEmail = resolvedProfile?.email ?? signedInEmail

    return (
      <div
        className={`min-h-screen w-full overflow-x-hidden selection:bg-amber-400/30 selection:text-amber-100 ${
          isCustomer ? 'bg-[#09080f] text-white' : 'bg-[#090807] text-[#faf7f2]'
        }`}
      >
        {isCustomer ? (
          <CustomerHeader
            activeView={customerView}
            customerEmail={displayEmail}
            isSigningOut={isSigningOut}
            onSelectView={setCustomerView}
            onSignOut={() => {
              void handleSignOut()
            }}
          />
        ) : (
          <header className="border-b border-amber-500/20 bg-[#0d0b09]">
            <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-10">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
                  Box Office
                </p>
                <h1 className="text-xl font-black tracking-[-0.03em] text-[#faf7f2] uppercase sm:text-2xl">
                  Event Ticket Booking
                </h1>
              </div>

              <nav aria-label="Account navigation" className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      aria-pressed={adminView === 'events'}
                      onClick={() => setAdminView('events')}
                      className={navButtonClass(adminView === 'events')}
                    >
                      Event management
                    </button>
                    <button
                      type="button"
                      aria-pressed={adminView === 'bookings'}
                      onClick={() => setAdminView('bookings')}
                      className={navButtonClass(adminView === 'bookings')}
                    >
                      All Bookings
                    </button>
                  </>
                )}
                {displayEmail !== null && (
                  <span className="text-sm text-stone-300">{displayEmail}</span>
                )}
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => {
                    void handleSignOut()
                  }}
                  className="rounded-lg border border-stone-700 bg-transparent px-3.5 py-1.5 text-xs font-semibold tracking-wide text-stone-200 uppercase transition-colors duration-150 hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0b09] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSigningOut ? 'Signing out…' : 'Sign out'}
                </button>
              </nav>
            </div>
          </header>
        )}

        <main
          className={
            isCustomer
              ? 'mx-auto w-full max-w-[1520px] px-4 pt-2 pb-12 sm:px-6 sm:pb-14 lg:px-10 xl:px-14'
              : 'mx-auto w-full max-w-6xl px-4 py-7 sm:px-6 sm:py-10 lg:px-10 lg:py-12'
          }
        >
          {profileState.status === 'error' ? (
            <section
              aria-label="Account verification error"
              className="dashboard-reveal mx-auto max-w-xl rounded-2xl border border-rose-500/40 bg-[#12100e] p-6 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-8"
            >
              <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
                Account Verification
              </p>
              <div role="alert" className="mt-3 text-sm leading-relaxed text-rose-200">
                {profileState.message}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={handleRetryProfile}
                  className="inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold tracking-wide text-[#090807] uppercase transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:bg-amber-400/55"
                >
                  Retry
                </button>
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => {
                    void handleSignOut()
                  }}
                  className="inline-flex items-center justify-center rounded-lg border border-stone-700 bg-transparent px-4 py-2 text-xs font-semibold tracking-wide text-stone-200 uppercase transition-colors duration-150 hover:border-amber-400 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSigningOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </section>
          ) : profileState.status !== 'loaded' ? (
            <section
              role="status"
              aria-live="polite"
              aria-busy="true"
              className="dashboard-reveal mx-auto max-w-xl rounded-2xl border border-amber-500/20 bg-[#12100e] px-6 py-12 text-center shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)]"
            >
              <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
                Account Verification
              </p>
              <p className="mt-2 text-sm font-medium text-amber-100">
                Loading your workspace…
              </p>
            </section>
          ) : isAdmin ? (
            adminView === 'bookings' ? (
              <AdminBookings
                accessToken={accessToken}
                onUnauthorized={handleUnauthorized}
              />
            ) : (
              <AdminPortal
                accessToken={accessToken}
                adminEmail={displayEmail}
                onUnauthorized={handleUnauthorized}
              />
            )
          ) : customerView === 'bookings' ? (
            <MyBookings
              key={bookingSessionKey}
              accessToken={accessToken}
              onUnauthorized={handleUnauthorized}
              onBackToEvents={() => setCustomerView('events')}
            />
          ) : (
            <UpcomingEventsDashboard
              accessToken={accessToken}
              bookingIdempotency={bookingIdempotency}
              onUnauthorized={handleUnauthorized}
            />
          )}
        </main>
      </div>
    )
  }

  return (
    <AuthScreen
      mode={mode}
      email={email}
      password={password}
      registerEmail={registerEmail}
      registerPassword={registerPassword}
      errorMessage={errorMessage}
      noticeMessage={noticeMessage}
      registerError={registerError}
      isSubmitting={isSubmitting}
      onEmailChange={setEmail}
      onPasswordChange={setPassword}
      onRegisterEmailChange={setRegisterEmail}
      onRegisterPasswordChange={setRegisterPassword}
      onSignInSubmit={handleSignInSubmit}
      onRegisterSubmit={handleRegisterSubmit}
      onOpenCreateAccount={openCreateAccount}
      onSwitchToSignIn={switchToSignIn}
    />
  )
}
