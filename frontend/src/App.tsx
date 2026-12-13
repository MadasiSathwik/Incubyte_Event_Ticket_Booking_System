import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AdminBookings from './AdminBookings'
import AdminPortal from './AdminPortal'
import AuthScreen, { type AuthMode } from './AuthScreen'
import CustomerHeader, { type CustomerView } from './CustomerHeader'
import MyBookings from './MyBookings'
import TicketBrandLogo from './TicketBrandLogo'
import UpcomingEventsDashboard from './UpcomingEventsDashboard'
import {
  clearCustomerRecoveryStorage,
  useBookingIdempotencyKey,
} from './bookingIdempotency'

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
  const verifiedCustomerEmail =
    accessToken !== null &&
    profileState.status === 'loaded' &&
    profileState.profile.role === 'user'
      ? profileState.profile.email
      : ''
  const {
    getOrCreateIdempotencyKey,
    getPendingPurchase,
    clearIdempotencyKey: clearPendingBookingKey,
    markIdempotencyKeyAmbiguous,
    pendingRecoveries,
    storageUnavailable,
  } = useBookingIdempotencyKey(bookingSessionKey, verifiedCustomerEmail)

  const bookingIdempotency = useMemo(
    () => ({
      getOrCreateIdempotencyKey,
      getPendingPurchase,
      clearIdempotencyKey: clearPendingBookingKey,
      markIdempotencyKeyAmbiguous,
      pendingRecoveries,
      storageUnavailable,
    }),
    [
      getOrCreateIdempotencyKey,
      getPendingPurchase,
      clearPendingBookingKey,
      markIdempotencyKeyAmbiguous,
      pendingRecoveries,
      storageUnavailable,
    ],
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
    const logoutCustomerEmail = verifiedCustomerEmail || signedInEmail || ''
    signOutInFlightRef.current = true
    setIsSigningOut(true)
    if (logoutCustomerEmail !== '') {
      clearCustomerRecoveryStorage(logoutCustomerEmail)
    }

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
  }, [accessToken, clearSession, signedInEmail, verifiedCustomerEmail])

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

  const adminNavButtonClass = (isActive: boolean) =>
    `group relative flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] ${
      isActive
        ? 'bg-[#1C2440] text-[#F8FAFC] ring-1 ring-[#6D4AFF]/50 shadow-[0_8px_22px_-12px_rgba(109,74,255,0.65)]'
        : 'text-[#A3ADC2] hover:bg-[#161C30] hover:text-[#F8FAFC]'
    }`

  if (accessToken !== null) {
    const resolvedProfile = profileState.status === 'loaded' ? profileState.profile : null
    const isAdmin = resolvedProfile?.role === 'admin'
    const isCustomer = resolvedProfile?.role === 'user'
    const displayEmail = resolvedProfile?.email ?? signedInEmail

    if (isAdmin) {
      return (
        <div className="min-h-screen w-full overflow-x-clip bg-[#080B14] text-[#F8FAFC] selection:bg-[#6D4AFF]/35 selection:text-white lg:pl-[17rem]">
          <aside className="admin-sidebar-shell border-b border-white/[0.08] bg-[#101525]/95 backdrop-blur-md lg:flex lg:flex-col lg:border-r lg:border-b-0">
            <div className="mx-auto flex w-full max-w-7xl flex-col gap-3.5 px-4 py-3.5 sm:px-6 lg:mx-0 lg:flex-1 lg:max-w-none lg:px-5 lg:py-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <TicketBrandLogo />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#22D3EE]">Admin Console</p>
                    <h1 className="text-[15px] leading-snug font-bold tracking-tight text-[#F8FAFC] sm:text-base">
                      Event Ticket Booking
                    </h1>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 lg:mt-4 lg:flex-1 lg:flex-col lg:items-stretch lg:justify-between">
                <nav
                  aria-label="Account navigation"
                  className="flex flex-wrap items-center gap-2 lg:flex-col lg:items-stretch lg:gap-1.5"
                >
                  <button
                    type="button"
                    aria-pressed={adminView === 'events'}
                    onClick={() => setAdminView('events')}
                    className={adminNavButtonClass(adminView === 'events')}
                  >
                    <span
                      aria-hidden="true"
                      className={`hidden h-4 w-1 rounded-full transition-opacity duration-150 lg:block ${
                        adminView === 'events'
                          ? 'bg-gradient-to-b from-[#6D4AFF] to-[#22D3EE] opacity-100'
                          : 'opacity-0'
                      }`}
                    />
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className={adminView === 'events' ? 'text-[#A78BFA]' : 'text-[#94A3B8]'}
                    >
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <path d="M16 2v4M8 2v4M3 10h18" />
                    </svg>
                    <span>Event management</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={adminView === 'bookings'}
                    onClick={() => setAdminView('bookings')}
                    className={adminNavButtonClass(adminView === 'bookings')}
                  >
                    <span
                      aria-hidden="true"
                      className={`hidden h-4 w-1 rounded-full transition-opacity duration-150 lg:block ${
                        adminView === 'bookings'
                          ? 'bg-gradient-to-b from-[#6D4AFF] to-[#22D3EE] opacity-100'
                          : 'opacity-0'
                      }`}
                    />
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className={adminView === 'bookings' ? 'text-[#A78BFA]' : 'text-[#94A3B8]'}
                    >
                      <path d="M4 7h16M4 12h16M4 17h10" />
                    </svg>
                    <span>All Bookings</span>
                  </button>
                </nav>

                <div className="flex flex-wrap items-center gap-3 lg:flex-col lg:items-stretch lg:border-t lg:border-white/[0.08] lg:pt-4">
                  {displayEmail !== null && (
                    <div className="min-w-0 lg:px-1">
                      <p className="hidden text-[11px] font-medium text-[#94A3B8] lg:block">
                        Signed in as
                      </p>
                      <p className="max-w-[14rem] truncate text-xs font-medium text-[#A3ADC2] lg:mt-0.5 lg:max-w-none lg:text-sm lg:text-[#F8FAFC]">
                        {displayEmail}
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isSigningOut}
                    onClick={() => {
                      void handleSignOut()
                    }}
                    className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-[#161C30] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#1C2440] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed disabled:opacity-60 lg:w-full"
                  >
                    {isSigningOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              </div>
            </div>
          </aside>

          <main className="w-full min-w-0 max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-8">
            {adminView === 'bookings' ? (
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
            )}
          </main>
        </div>
      )
    }

    return (
      <div className="min-h-screen w-full overflow-x-clip bg-[#080B14] text-[#F8FAFC] selection:bg-[#6D4AFF]/35 selection:text-white">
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
          <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#080B14]/82 backdrop-blur-md">
            <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-10">
              <div className="flex min-w-0 items-center gap-3">
                <TicketBrandLogo />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#22D3EE]">Box Office</p>
                  <h1 className="truncate text-lg font-bold tracking-tight text-[#F8FAFC] sm:text-xl">
                    Event Ticket Booking
                  </h1>
                </div>
              </div>

              <nav aria-label="Account navigation" className="flex flex-wrap items-center gap-3">
                {displayEmail !== null && (
                  <span className="text-sm text-[#A3ADC2]">{displayEmail}</span>
                )}
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => {
                    void handleSignOut()
                  }}
                  className="rounded-xl border border-slate-700/80 bg-[#161C30] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#1C2440] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14] disabled:cursor-not-allowed disabled:opacity-60"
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
              ? 'mx-auto w-full max-w-[1520px] px-4 pt-4 pb-12 sm:px-6 sm:pb-14 lg:px-10 xl:px-14'
              : 'mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10 lg:py-10'
          }
        >
          {profileState.status === 'error' ? (
            <section
              aria-label="Account verification error"
              className="dashboard-reveal mx-auto max-w-xl rounded-2xl border border-[#FB7185]/40 bg-[#161C30] p-6 shadow-[0_24px_64px_-24px_rgba(8,11,20,0.9)] sm:p-8"
            >
              <p className="text-xs font-semibold text-[#22D3EE]">Account Verification</p>
              <div role="alert" className="mt-3 text-sm leading-relaxed text-[#FECDD3]">
                {profileState.message}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={handleRetryProfile}
                  className="btn-primary-gradient inline-flex items-center justify-center rounded-xl px-4 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed"
                >
                  Retry
                </button>
                <button
                  type="button"
                  disabled={isSigningOut}
                  onClick={() => {
                    void handleSignOut()
                  }}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-[#1C2440] px-4 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#253054] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60"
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
              className="dashboard-reveal mx-auto max-w-xl rounded-2xl border border-white/[0.08] bg-[#161C30] px-6 py-12 text-center shadow-[0_24px_64px_-24px_rgba(8,11,20,0.9)]"
            >
              <p className="text-xs font-semibold text-[#22D3EE]">Account Verification</p>
              <p className="mt-2 text-sm font-medium text-[#A78BFA]">
                Loading your workspace…
              </p>
              <div
                aria-hidden="true"
                className="skeleton-shimmer mx-auto mt-5 h-2 w-40 rounded-full"
              />
            </section>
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
              onOpenMyBookings={() => setCustomerView('bookings')}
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
