import TicketBrandLogo from './TicketBrandLogo'

/**
 * Editorial stage masthead and headline for authentication screens.
 * Mounted outside the mode-switch key so switching forms never replays entrance motion.
 */
export default function AuthStageHero() {
  return (
    <section
      aria-label="Event showcase"
      className="relative flex flex-col justify-between px-1 py-2 sm:py-4 lg:min-h-[460px] lg:justify-center lg:py-8"
    >
      <div className="cinema-stagger-1 flex items-center gap-3">
        <TicketBrandLogo size="sm" />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold tracking-wide text-[#A78BFA]">
          <span>Box Office</span>
          <span aria-hidden="true" className="h-3 w-px bg-[#6D4AFF]/45" />
          <span className="text-[#22D3EE]">Live Events</span>
        </div>
      </div>

      <h1 className="cinema-stagger-2 mt-4 max-w-[11ch] text-[2.35rem] leading-[0.98] font-extrabold tracking-[-0.035em] text-[#F8FAFC] drop-shadow-[0_6px_28px_rgba(8,11,20,0.85)] sm:mt-5 sm:text-5xl lg:mt-7 lg:text-[4.15rem] xl:text-[4.65rem]">
        Event Ticket Booking
      </h1>

      <div className="cinema-stagger-3 mt-4 flex items-start gap-3 sm:mt-5 lg:mt-7">
        <span
          aria-hidden="true"
          className="mt-2.5 h-0.5 w-8 shrink-0 rounded-full bg-gradient-to-r from-[#6D4AFF] to-[#22D3EE]"
        />
        <p className="max-w-sm text-sm leading-relaxed text-[#A3ADC2] sm:text-base">
          Discover upcoming live events, explore venues and pricing, and book or manage your tickets.
        </p>
      </div>
    </section>
  )
}
