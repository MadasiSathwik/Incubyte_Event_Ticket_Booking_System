import type { FormEvent } from 'react'
import AuthBackdrop from './AuthBackdrop'
import AuthStageHero from './AuthStageHero'
import CredentialFields from './CredentialFields'

export type AuthMode = 'signIn' | 'register'

const PRIMARY_AUTH_BUTTON_CLASS_NAME =
  'btn-primary-gradient inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed'

const SECONDARY_AUTH_LINK_CLASS_NAME =
  'font-semibold text-[#A78BFA] underline decoration-[#6D4AFF]/55 underline-offset-4 transition-colors duration-150 hover:text-[#22D3EE] hover:decoration-[#22D3EE]/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60'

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
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#080B14] text-[#F8FAFC] selection:bg-[#6D4AFF]/35 selection:text-white">
      <AuthBackdrop />

      <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-7xl items-center px-4 py-6 sm:px-6 sm:py-10 lg:px-10 lg:py-12 xl:px-12">
        <div className="grid w-full grid-cols-1 items-center gap-6 sm:gap-8 lg:grid-cols-[1.2fr_minmax(380px,440px)] lg:gap-12 xl:gap-16">
          <AuthStageHero />

          <section
            aria-label={mode === 'signIn' ? 'Sign in' : 'Create account'}
            className="mx-auto w-full max-w-md rounded-2xl border border-white/12 bg-[#101525]/88 p-5 shadow-[0_32px_90px_-18px_rgba(8,11,20,0.95)] backdrop-blur-xl sm:p-8 lg:mx-0 lg:max-w-none lg:p-9"
          >
            <div key={mode} className="auth-panel-switch">
              <div
                aria-hidden="true"
                className="mb-5 h-0.5 w-12 rounded-full bg-gradient-to-r from-[#6D4AFF] to-[#22D3EE]"
              />

              {mode === 'signIn' ? (
                <>
                  <div className="mb-6">
                    <h2
                      id="sign-in-heading"
                      className="text-xl font-bold tracking-tight text-[#F8FAFC] sm:text-2xl"
                    >
                      Sign in to your account
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#A3ADC2]">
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
                        className="rounded-xl border border-[#34D399]/35 bg-[#34D399]/10 px-3.5 py-2.5 text-sm text-[#A7F3D0]"
                      >
                        {noticeMessage}
                      </div>
                    )}

                    {errorMessage !== null && (
                      <div
                        role="alert"
                        className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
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

                  <div className="mt-6 border-t border-white/10 pt-5 text-sm text-[#A3ADC2]">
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
                      className="text-xl font-bold tracking-tight text-[#F8FAFC] sm:text-2xl"
                    >
                      Create account
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#A3ADC2]">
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
                        className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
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

                  <div className="mt-6 border-t border-white/10 pt-5 text-sm text-[#A3ADC2]">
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
