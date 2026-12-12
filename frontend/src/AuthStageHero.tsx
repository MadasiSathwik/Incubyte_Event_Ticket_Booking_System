import TicketBrandLogo from './TicketBrandLogo'

/**
 * Editorial stage masthead and oversized title for the authentication views.
 * Kept outside the form transition container so switching modes does not replay entrance motion.
 */
export default function AuthStageHero() {
  return (
    <section
      aria-label="Event showcase"
      className="relative flex flex-col justify-between px-1 py-2 sm:py-4 lg:min-h-[460px] lg:justify-center lg:py-8"
    >
      <div className="cinema-stagger-1 flex items-center gap-3">
        <TicketBrandLogo size="sm" />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold tracking-[0.26em] text-amber-300/90 uppercase">
          <span>Box Office</span>
          <span aria-hidden="true" className="h-3 w-px bg-amber-400/35" />
          <span className="text-stone-300">Live Events</span>
        </div>
      </div>

      <h1 className="cinema-stagger-2 mt-4 max-w-[11ch] text-[2.35rem] leading-[0.94] font-black tracking-[-0.04em] text-[#faf7f2] uppercase drop-shadow-[0_6px_28px_rgba(0,0,0,0.75)] sm:mt-5 sm:text-5xl lg:mt-7 lg:text-[4.35rem] xl:text-[4.85rem]">
        Event Ticket Booking
      </h1>

      <div className="cinema-stagger-3 mt-4 flex items-start gap-3 sm:mt-5 lg:mt-7">
        <span aria-hidden="true" className="mt-2 h-px w-8 shrink-0 bg-amber-400/80" />
        <p className="max-w-sm text-sm leading-relaxed font-normal text-stone-300 sm:text-base">
          Discover upcoming live events, explore venues and pricing, and book or manage your tickets.
        </p>
      </div>
    </section>
  )
}
