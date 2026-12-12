import type { FormEvent } from 'react'
import AuthBackdrop from './AuthBackdrop'
import AuthStageHero from './AuthStageHero'
import CredentialFields from './CredentialFields'

export type AuthMode = 'signIn' | 'register'

const PRIMARY_AUTH_BUTTON_CLASS_NAME =
  'inline-flex w-full items-center justify-center rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-[#090807] shadow-[0_8px_24px_-10px_rgba(251,191,36,0.55)] transition-[background-color,box-shadow,transform] duration-150 ease-out hover:bg-amber-300 hover:shadow-[0_10px_28px_-8px_rgba(251,191,36,0.65)] active:translate-y-px active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:bg-amber-400/60 disabled:shadow-none'

const SECONDARY_AUTH_LINK_CLASS_NAME =
  'font-medium text-amber-300 underline decoration-amber-400/45 underline-offset-4 transition-colors duration-150 hover:text-amber-200 hover:decoration-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] disabled:cursor-not-allowed disabled:opacity-60'

interface AuthScreenProps {
  mode: AuthMode
  email: string
  password: string
  registerEmail: string
  registerPassword: string
  errorMessage: string | null
  noticeMessage: string | null
  registerError: string | null
  isSubmitting: boolean
  onEmailChange: (value: string) => void
  onPasswordChange: (value: string) => void
  onRegisterEmailChange: (value: string) => void
  onRegisterPasswordChange: (value: string) => void
  onSignInSubmit: (event: FormEvent<HTMLFormElement>) => void
  onRegisterSubmit: (event: FormEvent<HTMLFormElement>) => void
  onOpenCreateAccount: () => void
  onSwitchToSignIn: (prefillEmail?: string) => void
}

/**
 * Full-viewport concert-stage authentication screen supporting Sign in and Create account modes.
 */
export default function AuthScreen({
  mode,
  email,
  password,
  registerEmail,
  registerPassword,
  errorMessage,
  noticeMessage,
  registerError,
  isSubmitting,
  onEmailChange,
  onPasswordChange,
  onRegisterEmailChange,
  onRegisterPasswordChange,
  onSignInSubmit,
  onRegisterSubmit,
  onOpenCreateAccount,
  onSwitchToSignIn,
}: AuthScreenProps) {
  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#090807] text-[#faf7f2] selection:bg-amber-400/30 selection:text-amber-100">
      <AuthBackdrop />

      <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-7xl items-center px-4 py-6 sm:px-6 sm:py-10 lg:px-10 lg:py-12 xl:px-12">
        <div className="grid w-full grid-cols-1 items-center gap-6 sm:gap-8 lg:grid-cols-[1.2fr_minmax(380px,440px)] lg:gap-12 xl:gap-16">
          <AuthStageHero />

          <section
            aria-label={mode === 'signIn' ? 'Sign in' : 'Create account'}
            className="mx-auto w-full max-w-md rounded-2xl border border-amber-500/25 bg-[#12100e] p-5 shadow-[0_32px_90px_-16px_rgba(0,0,0,0.95)] sm:p-8 lg:mx-0 lg:max-w-none lg:p-9"
          >
            <div key={mode} className="auth-panel-switch">
              <div aria-hidden="true" className="mb-5 h-0.5 w-10 bg-amber-400" />

              {mode === 'signIn' ? (
                <>
                  <div className="mb-6">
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
                    onSubmit={onSignInSubmit}
                    className="space-y-5"
                  >
                    <CredentialFields
                      key="sign-in-fields"
                      idPrefix="sign-in"
                      email={email}
                      onEmailChange={onEmailChange}
                      password={password}
                      onPasswordChange={onPasswordChange}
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
                      className={PRIMARY_AUTH_BUTTON_CLASS_NAME}
                    >
                      {isSubmitting ? 'Signing in…' : 'Sign in'}
                    </button>
                  </form>

                  <div className="mt-6 border-t border-stone-800/90 pt-5 text-sm text-stone-400">
                    First time here?{' '}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={onOpenCreateAccount}
                      className={SECONDARY_AUTH_LINK_CLASS_NAME}
                    >
                      Create account
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="mb-6">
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
                    onSubmit={onRegisterSubmit}
                    className="space-y-5"
                  >
                    <CredentialFields
                      key="register-fields"
                      idPrefix="register"
                      email={registerEmail}
                      onEmailChange={onRegisterEmailChange}
                      password={registerPassword}
                      onPasswordChange={onRegisterPasswordChange}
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
                      className={PRIMARY_AUTH_BUTTON_CLASS_NAME}
                    >
                      {isSubmitting ? 'Creating account…' : 'Create account'}
                    </button>
                  </form>

                  <div className="mt-6 border-t border-stone-800/90 pt-5 text-sm text-stone-400">
                    Already have an account?{' '}
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => onSwitchToSignIn(registerEmail || undefined)}
                      className={SECONDARY_AUTH_LINK_CLASS_NAME}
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

