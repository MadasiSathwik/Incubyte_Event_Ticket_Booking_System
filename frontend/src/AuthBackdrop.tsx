import concertBackdropUrl from './assets/concert-backdrop.jpg'

/**
 * Full-viewport concert photography backdrop with deep indigo/blue directional scrims
 * and restrained violet-cyan atmospheric lighting.
 */
export default function AuthBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden bg-[#080B14] select-none"
    >
      <img
        src={concertBackdropUrl}
        alt=""
        decoding="async"
        className="cinema-backdrop-motion h-full w-full object-cover object-[28%_38%] opacity-70 lg:object-center lg:opacity-80"
      />
      <div className="cinema-atmosphere-pulse absolute inset-0" />
      {/* Deep navy and violet scrims preserving stage light beams while anchoring crisp contrast */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#080B14]/70 via-[#101525]/55 to-[#080B14] lg:bg-gradient-to-r lg:from-[#080B14]/82 lg:via-[#101525]/48 lg:to-[#080B14]/94" />
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#080B14] via-[#080B14]/80 to-transparent" />
    </div>
  )
}
