interface TicketBrandLogoProps {
  size?: 'sm' | 'md'
}

/**
 * Shared notched ticket emblem used consistently across authentication and customer header navigation.
 */
export default function TicketBrandLogo({ size = 'md' }: TicketBrandLogoProps) {
  const dimensionClass = size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-10 w-10 rounded-xl'
  const iconSize = size === 'sm' ? 16 : 20

  return (
    <span
      data-testid="ticket-brand-logo"
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center border border-white/15 bg-gradient-to-br from-fuchsia-500/20 via-violet-500/15 to-amber-400/20 text-amber-300 shadow-[0_8px_24px_-12px_rgba(217,70,239,0.55)] ${dimensionClass}`}
    >
      <svg
        viewBox="0 0 24 24"
        width={iconSize}
        height={iconSize}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 8.5a1.5 1.5 0 0 1 1.5-1.5h15A1.5 1.5 0 0 1 21 8.5v2a1.5 1.5 0 0 0 0 3v2a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5v-2a1.5 1.5 0 0 0 0-3v-2Z" />
        <path d="M15 7.5v9" strokeDasharray="2 2" />
      </svg>
    </span>
  )
}

