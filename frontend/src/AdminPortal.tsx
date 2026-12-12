interface AdminPortalProps {
  adminEmail: string | null
  onBackToEvents: () => void
}

export default function AdminPortal({ adminEmail, onBackToEvents }: AdminPortalProps) {
  return (
    <section
      aria-labelledby="admin-portal-heading"
      className="dashboard-reveal w-full space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-amber-500/20 pb-4">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.24em] text-amber-300/85 uppercase">
            Admin Portal
          </p>
          <h2
            id="admin-portal-heading"
            className="mt-1.5 text-2xl font-black tracking-[-0.03em] text-[#faf7f2] uppercase sm:text-3xl"
          >
            Event management
          </h2>
        </div>

        <button
          type="button"
          onClick={onBackToEvents}
          className="inline-flex items-center justify-center rounded-lg border border-amber-500/35 bg-transparent px-4 py-2 text-xs font-semibold tracking-wide text-amber-200 uppercase transition-colors duration-150 hover:border-amber-400 hover:bg-amber-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090807]"
        >
          Back to events
        </button>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-amber-500/25 bg-[#12100e] p-6 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.9)] sm:p-8">
        <div
          aria-hidden="true"
          className="stage-ambient-glow pointer-events-none absolute inset-0 opacity-65"
        />
        <div className="relative z-10 max-w-2xl space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/45 bg-amber-400/15 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200 uppercase">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              Administrator Access
            </span>
            {adminEmail !== null && (
              <span className="text-sm text-stone-300">{adminEmail}</span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-stone-300">
            This workspace is reserved for managing upcoming events, venue pricing, and seat
            inventory.
          </p>
        </div>
      </div>
    </section>
  )
}

