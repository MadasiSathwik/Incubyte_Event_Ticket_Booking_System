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
 * Sticky customer header spanning up to 1520px with translucent dark blur, notched ticket
 * brand mark, animated active route indicator, accessible profile menu, and mobile drawer.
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
    `relative rounded-xl px-4 py-2 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14] ${
      isActive
        ? 'bg-[#1C2440] text-[#F8FAFC] ring-1 ring-[#6D4AFF]/45 shadow-[0_8px_22px_-12px_rgba(109,74,255,0.65)]'
        : 'text-[#A3ADC2] hover:bg-[#161C30] hover:text-[#F8FAFC]'
    }`

  const initials = getCustomerInitials(customerEmail)
  const handleLabel = customerEmail ? customerEmail.split('@')[0] : 'Account'

  function selectAndCloseMenus(view: CustomerView) {
    onSelectView(view)
    setIsMobileMenuOpen(false)
    setIsAccountMenuOpen(false)
  }

  return (
    <header className="sticky top-0 z-30 w-full border-b border-white/[0.08] bg-[#080B14]/88 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1520px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-10 xl:px-14">
        <div className="flex min-w-0 items-center gap-3">
          <TicketBrandLogo />
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold tracking-tight text-[#F8FAFC] sm:text-xl">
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
            <span>Explore Events</span>
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-3 bottom-0.5 left-3 h-0.5 origin-center rounded-full bg-gradient-to-r from-[#6D4AFF] to-[#22D3EE] transition-all duration-200 ${
                activeView === 'events' ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
              }`}
            />
          </button>
          <button
            type="button"
            aria-pressed={activeView === 'bookings'}
            onClick={() => selectAndCloseMenus('bookings')}
            className={navLinkClass(activeView === 'bookings')}
          >
            <span>My Bookings</span>
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-3 bottom-0.5 left-3 h-0.5 origin-center rounded-full bg-gradient-to-r from-[#6D4AFF] to-[#22D3EE] transition-all duration-200 ${
                activeView === 'bookings' ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0'
              }`}
            />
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
              className="inline-flex items-center gap-2.5 rounded-full border border-white/12 bg-[#101525] py-1 pr-3 pl-1 text-xs font-medium text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#161C30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14]"
            >
              <span
                aria-hidden="true"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#6D4AFF] to-[#22D3EE] text-[11px] font-bold tracking-tight text-white"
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
                className={`text-[#94A3B8] transition-transform duration-150 ${isAccountMenuOpen ? 'rotate-180' : ''}`}
              >
                <path d="M5 7.5 10 12.5 15 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>

            {isAccountMenuOpen && (
              <div
                id="customer-account-menu"
                role="region"
                aria-label="Customer account menu"
                className="auth-panel-switch absolute right-0 mt-2 w-64 rounded-2xl border border-white/12 bg-[#1C2440] p-3.5 shadow-[0_24px_64px_-16px_rgba(8,11,20,0.95)]"
              >
                <div className="border-b border-white/10 pb-3">
                  <p className="text-xs font-semibold text-[#22D3EE]">Signed in</p>
                  {customerEmail !== null && (
                    <p className="mt-1 truncate text-sm font-medium text-[#F8FAFC]">
                      {customerEmail}
                    </p>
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
                    className="inline-flex w-full items-center justify-center rounded-xl border border-white/12 bg-[#101525] px-3 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:bg-[#161C30] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#1C2440] disabled:cursor-not-allowed disabled:opacity-60"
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
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-[#101525] text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:text-[#A78BFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14] md:hidden"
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
          className="auth-panel-switch mx-4 mb-3 rounded-2xl border border-white/12 bg-[#161C30] p-4 shadow-[0_24px_64px_-16px_rgba(8,11,20,0.95)] sm:mx-6 md:hidden"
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
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#6D4AFF] to-[#22D3EE] text-xs font-bold text-white"
              >
                {initials}
              </span>
              <span className="truncate text-xs text-[#A3ADC2]">{customerEmail ?? 'Signed in'}</span>
            </div>
            <button
              type="button"
              disabled={isSigningOut}
              onClick={() => {
                setIsMobileMenuOpen(false)
                onSignOut()
              }}
              className="shrink-0 rounded-xl border border-white/12 bg-[#1C2440] px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC] transition-colors duration-150 hover:border-[#A78BFA]/55 hover:text-[#A78BFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#161C30] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSigningOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </nav>
      )}
    </header>
  )
}
