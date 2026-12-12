import concertBackdropUrl from './assets/concert-backdrop.jpg'

/**
 * Full-viewport concert photography backdrop with directional charcoal scrims and
 * restrained warm atmospheric stage pulse to keep typography legible across viewports.
 */
export default function AuthBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden bg-[#090807] select-none"
    >
      <img
        src={concertBackdropUrl}
        alt=""
        decoding="async"
        className="cinema-backdrop-motion h-full w-full object-cover object-[28%_38%] opacity-75 lg:object-center lg:opacity-85"
      />
      <div className="cinema-atmosphere-pulse absolute inset-0" />
      {/* Directional dark charcoal framing preserving stage beam highlights while anchoring readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#090807]/55 via-[#090807]/45 to-[#090807] lg:bg-gradient-to-r lg:from-[#090807]/75 lg:via-[#090807]/40 lg:to-[#090807]/95" />
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#090807] via-[#090807]/75 to-transparent" />
    </div>
  )
}

