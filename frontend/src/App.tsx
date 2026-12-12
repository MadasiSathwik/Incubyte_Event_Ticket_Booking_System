import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import AdminBookings from './AdminBookings'
import AdminPortal from './AdminPortal'
import MyBookings from './MyBookings'
import UpcomingEventsDashboard from './UpcomingEventsDashboard'

type AuthMode = 'signIn' | 'register'
type CustomerView = 'events' | 'bookings'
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

const INPUT_CLASS_NAME =
  'mt-2 block w-full rounded-lg border border-stone-700 bg-[#0d0b09] px-3.5 py-2.5 text-base text-[#faf7f2] placeholder:text-stone-500 transition-colors duration-150 focus:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] read-only:opacity-60 sm:text-sm'

const PRIMARY_BUTTON_CLASS_NAME =
  'inline-flex w-full items-center justify-center rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-[#090807] transition-colors duration-150 hover:bg-amber-300 active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] disabled:cursor-not-allowed disabled:bg-amber-400/60'

const LINK_BUTTON_CLASS_NAME =
  'font-medium text-amber-300 underline decoration-amber-400/40 underline-offset-4 transition-colors duration-150 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#141210] disabled:cursor-not-allowed disabled:opacity-60'

interface CredentialFieldsProps {
  idPrefix: string
  email: string
  onEmailChange: (value: string) => void
  password: string
  onPasswordChange: (value: string) => void
  passwordAutoComplete: 'current-password' | 'new-password'
  isSubmitting: boolean
}

function CredentialFields({
  idPrefix,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  passwordAutoComplete,
  isSubmitting,
}: CredentialFieldsProps) {
  const emailId = `${idPrefix}-email`
  const passwordId = `${idPrefix}-password`

  return (
    <>
      <div>
        <label htmlFor={emailId} className="block text-sm font-medium text-stone-200">
          Email
        </label>
        <input
          id={emailId}
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          readOnly={isSubmitting}
          placeholder="you@example.com"
          className={INPUT_CLASS_NAME}
        />
      </div>

      <div>
        <label htmlFor={passwordId} className="block text-sm font-medium text-stone-200">
          Password
        </label>
        <input
          id={passwordId}
          name="password"
          type="password"
          autoComplete={passwordAutoComplete}
          required
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          readOnly={isSubmitting}
          className={INPUT_CLASS_NAME}
        />
      </div>
    </>
  )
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
  const submitInFlightRef = useRef(false)
  const signOutInFlightRef = useRef(false)
  const isMountedRef = useRef(true)
  const profileRequestIdRef = useRef(0)
  const sessionEpochRef = useRef(0)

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
    [],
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
      <div className="min-h-screen w-full overflow-x-hidden bg-[#090807] text-[#faf7f2] selection:bg-amber-400/30 selection:text-amber-100">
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
              {isCustomer && (
                <>
                  <button
                    type="button"
                    aria-pressed={customerView === 'events'}
                    onClick={() => setCustomerView('events')}
                    className={navButtonClass(customerView === 'events')}
                  >
                    Upcoming events
                  </button>
                  <button
                    type="button"
                    aria-pressed={customerView === 'bookings'}
                    onClick={() => setCustomerView('bookings')}
                    className={navButtonClass(customerView === 'bookings')}
                  >
                    My Bookings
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

        <main className="mx-auto w-full max-w-6xl px-4 py-7 sm:px-6 sm:py-10 lg:px-10 lg:py-12">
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
              accessToken={accessToken}
              onUnauthorized={handleUnauthorized}
              onBackToEvents={() => setCustomerView('events')}
            />
          ) : (
            <UpcomingEventsDashboard
              accessToken={accessToken}
              onUnauthorized={handleUnauthorized}
            />
          )}
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#090807] text-[#faf7f2] selection:bg-amber-400/30 selection:text-amber-100">
      <main className="mx-auto flex min-h-screen w-full max-w-6xl items-center px-4 py-6 sm:px-6 lg:px-10 lg:py-12">
        <div className="grid w-full grid-cols-1 overflow-hidden rounded-2xl border border-amber-500/20 bg-[#12100e] shadow-[0_32px_90px_-24px_rgba(0,0,0,0.95)] lg:grid-cols-[1.15fr_0.85fr]">
          {/* Concert Poster */}
          <section
            aria-label="Event poster"
            className="relative flex flex-col justify-between overflow-hidden border-b border-amber-500/15 bg-[#0d0b09] px-5 py-6 sm:px-8 sm:py-8 lg:min-h-[560px] lg:border-r lg:border-b-0 lg:px-10 lg:py-10"
          >
            <div aria-hidden="true" className="stage-ambient-glow pointer-events-none absolute inset-0" />
            <div
              aria-hidden="true"
              className="poster-spotlight pointer-events-none absolute -inset-y-8 left-0 w-3/4"
            />

            <header className="relative z-10 flex items-center justify-between gap-4 border-b border-amber-500/20 pb-3 text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
              <span>Box Office</span>
              <span className="text-stone-400">Live Admission</span>
            </header>

            <div className="relative z-10 my-5 lg:my-8">
              <h1 className="poster-title-reveal max-w-[13ch] text-3xl font-black tracking-[-0.035em] text-[#faf7f2] uppercase sm:text-4xl lg:text-[3.5rem] lg:leading-[0.94]">
                Event Ticket Booking
              </h1>
            </div>

            {/* Single geometric stage-spotlight & amphitheater visual */}
            <div
              aria-hidden="true"
              className="relative z-10 mt-1 h-24 w-full overflow-hidden rounded-lg border border-amber-500/20 bg-[#090807]/80 sm:h-32 lg:mt-auto lg:h-52"
            >
              <svg
                viewBox="0 0 420 200"
                preserveAspectRatio="xMidYMid slice"
                className="h-full w-full"
                fill="none"
              >
                <defs>
                  <linearGradient id="stageBeam" x1="210" y1="0" x2="210" y2="180" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.48" />
                    <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
                  </linearGradient>
                  <radialGradient id="stageFloor" cx="50%" cy="100%" r="60%">
                    <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#090807" stopOpacity="0" />
                  </radialGradient>
                </defs>

                <rect width="420" height="200" fill="#090807" />
                <ellipse cx="210" cy="186" rx="190" ry="48" fill="url(#stageFloor)" />
                <polygon points="210,8 56,192 364,192" fill="url(#stageBeam)" />

                <circle cx="210" cy="16" r="5" fill="#fbbf24" />
                <circle cx="210" cy="16" r="14" stroke="#fbbf24" strokeOpacity="0.45" strokeWidth="1" />

                <path d="M96 184 A118 74 0 0 1 324 184" stroke="#f59e0b" strokeOpacity="0.45" strokeWidth="1.25" />
                <path d="M62 184 A154 102 0 0 1 358 184" stroke="#f59e0b" strokeOpacity="0.28" strokeWidth="1" />
                <path d="M26 184 A192 132 0 0 1 394 184" stroke="#f59e0b" strokeOpacity="0.16" strokeWidth="1" />

                <line x1="24" y1="184" x2="396" y2="184" stroke="#fbbf24" strokeOpacity="0.5" strokeWidth="1.25" />
              </svg>
            </div>
          </section>

          {/* Quiet, Readable Auth Panel */}
          <section
            aria-label={mode === 'signIn' ? 'Sign in' : 'Create account'}
            className="flex flex-col justify-center bg-[#141210] px-5 py-7 sm:px-8 sm:py-10 lg:px-10 lg:py-12"
          >
            <div className="mx-auto w-full max-w-sm">
              {mode === 'signIn' ? (
                <>
                  <div className="mb-7">
                    <h2
                      id="sign-in-heading"
                      className="text-xl font-semibold tracking-tight text-[#faf7f2] sm:text-2xl"
                    >
                      Sign in to your account
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-stone-400">
                      Enter your registered email and password to start a session.
                    </p>
                  </div>

                  <form
                    key="sign-in"
                    aria-labelledby="sign-in-heading"
                    onSubmit={handleSignInSubmit}
                    className="space-y-5"
                  >
                    <CredentialFields
                      idPrefix="sign-in"
                      email={email}
                      onEmailChange={setEmail}
                      password={password}
                      onPasswordChange={setPassword}
                      passwordAutoComplete="current-password"
                      isSubmitting={isSubmitting}
                    />

                    {noticeMessage !== null && (
                      <div
                        role="status"
                        className="rounded-lg border border-amber-400/40 bg-amber-950/35 px-3.5 py-2.5 text-sm text-amber-100"
                      >
                        {noticeMessage}
                      </div>
                    )}

                    {errorMessage !== null && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
                      >
                        {errorMessage}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className={PRIMARY_BUTTON_CLASS_NAME}
                    >
                      {isSubmitting ? 'Signing in…' : 'Sign in'}
                    </button>
                  </form>

                  <div className="mt-6 border-t border-stone-800 pt-5 text-sm text-stone-400">
                    First time here?{' '}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={openCreateAccount}
                      className={LINK_BUTTON_CLASS_NAME}
                    >
                      Create account
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="mb-7">
                    <h2
                      id="create-account-heading"
                      className="text-xl font-semibold tracking-tight text-[#faf7f2] sm:text-2xl"
                    >
                      Create account
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-stone-400">
                      Register with your email and a new password, then sign in.
                    </p>
                  </div>

                  <form
                    key="register"
                    aria-labelledby="create-account-heading"
                    onSubmit={handleRegisterSubmit}
                    className="space-y-5"
                  >
                    <CredentialFields
                      idPrefix="register"
                      email={registerEmail}
                      onEmailChange={setRegisterEmail}
                      password={registerPassword}
                      onPasswordChange={setRegisterPassword}
                      passwordAutoComplete="new-password"
                      isSubmitting={isSubmitting}
                    />

                    {registerError !== null && (
                      <div
                        role="alert"
                        className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200"
                      >
                        {registerError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className={PRIMARY_BUTTON_CLASS_NAME}
                    >
                      {isSubmitting ? 'Creating account…' : 'Create account'}
                    </button>
                  </form>

                  <div className="mt-6 border-t border-stone-800 pt-5 text-sm text-stone-400">
                    Already have an account?{' '}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => switchToSignIn(registerEmail || undefined)}
                      className={LINK_BUTTON_CLASS_NAME}
                    >
                      Sign in
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}
