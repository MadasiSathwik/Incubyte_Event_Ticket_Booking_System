import { useState } from 'react'

const AUTH_INPUT_CLASS_NAME =
  'block w-full rounded-lg border border-stone-700/90 bg-[#0d0b09] px-3.5 py-2.5 text-base text-[#faf7f2] placeholder:text-stone-500 transition-[border-color,box-shadow,background-color] duration-150 ease-out hover:border-stone-600 focus:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#12100e] read-only:opacity-60 sm:text-sm'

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
 * Reusable email and password inputs with an accessible password visibility toggle.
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
          className={`${AUTH_INPUT_CLASS_NAME} mt-2`}
        />
      </div>

      <div>
        <label htmlFor={passwordId} className="block text-sm font-medium text-stone-200">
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
            className="absolute inset-y-1 right-1 inline-flex w-9 items-center justify-center rounded-md text-stone-400 transition-colors duration-150 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#0d0b09] disabled:cursor-not-allowed disabled:opacity-50"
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

