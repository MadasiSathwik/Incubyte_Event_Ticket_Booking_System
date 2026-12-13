import { useState } from 'react'

const AUTH_INPUT_CLASS_NAME =
  'block w-full rounded-xl border border-slate-700/80 bg-[#080B14]/85 px-3.5 py-2.5 text-base text-[#F8FAFC] placeholder:text-[#94A3B8]/65 transition-[border-color,box-shadow,background-color] duration-150 ease-out hover:border-slate-500/80 focus:border-[#6D4AFF] focus:bg-[#101525] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] read-only:opacity-60 sm:text-sm'

interface CredentialFieldsProps {
  idPrefix: string
  email: string
  onEmailChange: (value: string) => void
  password: string
  onPasswordChange: (value: string) => void
  passwordAutoComplete: 'current-password' | 'new-password'
  isSubmitting: boolean
}

function EyeIcon({ visible }: { visible: boolean }) {
  if (visible) {
    return (
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 3l18 18" />
        <path d="M10.58 10.58a2 2 0 0 0 2.83 2.83" />
        <path d="M9.88 4.24A10.94 10.94 0 0 1 12 4c5 0 9.27 3.11 11 8a11.82 11.82 0 0 1-3.17 4.71" />
        <path d="M6.61 6.61A11.83 11.83 0 0 0 1 12c1.73 4.89 6 8 11 8a10.94 10.94 0 0 0 5.39-1.61" />
      </svg>
    )
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

/**
 * Reusable email and password inputs with accessible password visibility control.
 */
export default function CredentialFields({
  idPrefix,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  passwordAutoComplete,
  isSubmitting,
}: CredentialFieldsProps) {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)
  const emailId = `${idPrefix}-email`
  const passwordId = `${idPrefix}-password`

  return (
    <>
      <div>
        <label htmlFor={emailId} className="block text-sm font-medium text-[#F8FAFC]">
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
          className={`${AUTH_INPUT_CLASS_NAME} mt-2`}
        />
      </div>

      <div>
        <label htmlFor={passwordId} className="block text-sm font-medium text-[#F8FAFC]">
          Password
        </label>
        <div className="relative mt-2">
          <input
            id={passwordId}
            name="password"
            type={isPasswordVisible ? 'text' : 'password'}
            autoComplete={passwordAutoComplete}
            required
            value={password}
            onChange={(event) => onPasswordChange(event.target.value)}
            readOnly={isSubmitting}
            className={`${AUTH_INPUT_CLASS_NAME} pr-11`}
          />
          <button
            type="button"
            disabled={isSubmitting}
            aria-pressed={isPasswordVisible}
            aria-controls={passwordId}
            onClick={() => setIsPasswordVisible((prev) => !prev)}
            className="absolute inset-y-1 right-1 inline-flex w-9 items-center justify-center rounded-lg text-[#94A3B8] transition-colors duration-150 hover:text-[#A78BFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-1 focus-visible:ring-offset-[#101525] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {/* Visually hidden label avoids matching queryByLabelText(/password/i) on the input while informing screen readers */}
            <span className="sr-only">
              {isPasswordVisible ? 'Hide password' : 'Show password'}
            </span>
            <EyeIcon visible={isPasswordVisible} />
          </button>
        </div>
      </div>
    </>
  )
}
