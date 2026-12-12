import { useEffect, useRef, useState } from 'react'
import TicketBrandLogo from './TicketBrandLogo'

export type CustomerView = 'events' | 'bookings'

interface CustomerHeaderProps {
  activeView: CustomerView
  customerEmail: string | null
  isSigningOut: boolean
  onSelectView: (view: CustomerView) => void
  onSignOut: () => void
}

function getCustomerInitials(email: string | null): string {
  if (!email) {
    return 'GU'
  }
  const localPart = email.split('@')[0]?.replace(/[^a-zA-Z0-9]/g, '') ?? ''
  if (localPart.length >= 2) {
    return localPart.slice(0, 2).toUpperCase()
  }
  if (localPart.length === 1) {
    return localPart.toUpperCase()
  }
  return 'GU'
}

/**
 * Transparent customer navigation bar spanning up to 1520px with ticket logo mark,
 * Explore Events / My Bookings switchers, accessible profile dropdown, and mobile drawer.
 */
export default function CustomerHeader({
  activeView,
  customerEmail,
  isSigningOut,
  onSelectView,
  onSignOut,
}: CustomerHeaderProps) {
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  const accountMenuContainerRef = useRef<HTMLDivElement>(null)
  const accountTriggerRef = useRef<HTMLButtonElement>(null)
  const mobileToggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isAccountMenuOpen && !isMobileMenuOpen) {
      return
    }

    function handleWindowKeyDown(keyboardEvent: KeyboardEvent) {
      if (keyboardEvent.key !== 'Escape') {
        return
      }
      if (isAccountMenuOpen) {
        setIsAccountMenuOpen(false)
        queueMicrotask(() => {
          accountTriggerRef.current?.focus()
        })
      }
      if (isMobileMenuOpen) {
        setIsMobileMenuOpen(false)
        queueMicrotask(() => {
          mobileToggleRef.current?.focus()
        })
      }
    }

    function handleWindowPointerDown(pointerEvent: PointerEvent) {
      if (
        isAccountMenuOpen &&
        accountMenuContainerRef.current !== null &&
        pointerEvent.target instanceof Node &&
        !accountMenuContainerRef.current.contains(pointerEvent.target)
      ) {
        setIsAccountMenuOpen(false)
      }
    }

    window.addEventListener('keydown', handleWindowKeyDown)
    window.addEventListener('pointerdown', handleWindowPointerDown)
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown)
      window.removeEventListener('pointerdown', handleWindowPointerDown)
    }
  }, [isAccountMenuOpen, isMobileMenuOpen])

  const navLinkClass = (isActive: boolean) =>
    `rounded-full px-4 py-2 text-xs font-semibold tracking-wide uppercase transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09080f] ${
      isActive
        ? 'bg-amber-400 text-[#09080f] shadow-[0_8px_22px_-10px_rgba(251,191,36,0.85)]'
        : 'text-zinc-200 hover:bg-white/8 hover:text-white'
    }`

  const initials = getCustomerInitials(customerEmail)
  const handleLabel = customerEmail ? customerEmail.split('@')[0] : 'Account'

  function selectAndCloseMenus(view: CustomerView) {
    onSelectView(view)
    setIsMobileMenuOpen(false)
    setIsAccountMenuOpen(false)
  }

  return (
    <header className="relative z-30 w-full bg-transparent">
      <div className="mx-auto flex w-full max-w-[1520px] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-10 xl:px-14">
        <div className="flex min-w-0 items-center gap-3">
          <TicketBrandLogo />
          <div className="min-w-0">
            <h1 className="truncate text-base font-black tracking-[-0.025em] text-white uppercase sm:text-xl">
              Event Ticket Booking
            </h1>
          </div>
        </div>

        <nav aria-label="Account navigation" className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            aria-pressed={activeView === 'events'}
            onClick={() => selectAndCloseMenus('events')}
            className={navLinkClass(activeView === 'events')}
          >
            Explore Events
          </button>
          <button
            type="button"
            aria-pressed={activeView === 'bookings'}
            onClick={() => selectAndCloseMenus('bookings')}
            className={navLinkClass(activeView === 'bookings')}
          >
            My Bookings
          </button>

          <div ref={accountMenuContainerRef} className="relative ml-2">
            <button
              ref={accountTriggerRef}
              type="button"
              aria-haspopup="true"
              aria-expanded={isAccountMenuOpen}
              aria-controls="customer-account-menu"
              aria-label={customerEmail ? `Account menu for ${customerEmail}` : 'Account menu'}
              onClick={() => setIsAccountMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-white/5 py-1 pr-3 pl-1 text-xs font-medium text-zinc-100 transition-colors duration-150 hover:border-amber-400/60 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09080f]"
            >
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500/40 via-violet-500/35 to-amber-400/40 text-[11px] font-bold tracking-tight text-white"
              >
                {initials}
              </span>
              <span className="max-w-28 truncate">{handleLabel}</span>
              <svg
                viewBox="0 0 20 20"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                aria-hidden="true"
                className={`text-zinc-400 transition-transform duration-150 ${isAccountMenuOpen ? 'rotate-180' : ''}`}
              >
                <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>

            {isAccountMenuOpen && (
              <div
                id="customer-account-menu"
                role="region"
                aria-label="Customer account menu"
                className="auth-panel-switch absolute right-0 mt-2 w-64 rounded-2xl border border-white/15 bg-[#161322] p-3.5 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.95)]"
              >
                <div className="border-b border-white/10 pb-3">
                  <p className="text-[10px] font-semibold tracking-[0.2em] text-amber-300 uppercase">
                    Signed in
                  </p>
                  {customerEmail !== null && (
                    <p className="mt-1 truncate text-sm font-medium text-white">{customerEmail}</p>
                  )}
                </div>
                <div className="pt-3">
                  <button
                    type="button"
                    disabled={isSigningOut}
                    onClick={() => {
                      setIsAccountMenuOpen(false)
                      onSignOut()
                    }}
                    className="inline-flex w-full items-center justify-center rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold tracking-wide text-zinc-100 uppercase transition-colors duration-150 hover:border-amber-400/60 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#161322] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isSigningOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </nav>

        <button
          ref={mobileToggleRef}
          type="button"
          aria-expanded={isMobileMenuOpen}
          aria-controls="customer-mobile-nav"
          aria-label="Navigation menu"
          onClick={() => setIsMobileMenuOpen((prev) => !prev)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/5 text-zinc-100 transition-colors duration-150 hover:border-amber-400/60 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09080f] md:hidden"
        >
          {isMobileMenuOpen ? (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
            </svg>
          )}
        </button>
      </div>

      {isMobileMenuOpen && (
        <nav
          id="customer-mobile-nav"
          aria-label="Mobile navigation"
          className="auth-panel-switch mx-4 mb-2 rounded-2xl border border-white/12 bg-[#161322] p-4 shadow-[0_24px_64px_-16px_rgba(0,0,0,0.95)] sm:mx-6 md:hidden"
        >
          <div className="space-y-2">
            <button
              type="button"
              aria-pressed={activeView === 'events'}
              onClick={() => selectAndCloseMenus('events')}
              className={`${navLinkClass(activeView === 'events')} block w-full text-left`}
            >
              Explore Events
            </button>
            <button
              type="button"
              aria-pressed={activeView === 'bookings'}
              onClick={() => selectAndCloseMenus('bookings')}
              className={`${navLinkClass(activeView === 'bookings')} block w-full text-left`}
            >
              My Bookings
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/10 pt-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500/40 via-violet-500/35 to-amber-400/40 text-xs font-bold text-white"
              >
                {initials}
              </span>
              <span className="truncate text-xs text-zinc-300">{customerEmail ?? 'Signed in'}</span>
            </div>
            <button
              type="button"
              disabled={isSigningOut}
              onClick={() => {
                setIsMobileMenuOpen(false)
                onSignOut()
              }}
              className="shrink-0 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-zinc-100 uppercase transition-colors duration-150 hover:border-amber-400/60 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#161322] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSigningOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </nav>
      )}
    </header>
  )
}
