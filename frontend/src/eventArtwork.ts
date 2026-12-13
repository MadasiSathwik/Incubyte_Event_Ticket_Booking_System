import concertArtworkUrl from './assets/discovery-concert.jpg'
import concertCarnivalArtworkUrl from './assets/concert-carnival.jpg'
import concertStadiumArtworkUrl from './assets/concert-stadium.jpg'
import arenaArtworkUrl from './assets/discovery-arena.jpg'
import musicArtworkUrl from './assets/discovery-music.jpg'
import musicAcousticArtworkUrl from './assets/music-acoustic.jpg'
import musicClassicalArtworkUrl from './assets/music-classical.jpg'
import musicSunsetArtworkUrl from './assets/music-sunset.jpg'
import musicJazzClubArtworkUrl from './assets/music-jazz-club.jpg'
import theaterArtworkUrl from './assets/discovery-theater.jpg'
import comedySpotlightArtworkUrl from './assets/comedy-spotlight.jpg'
import comedyCellarArtworkUrl from './assets/comedy-cellar.jpg'
import theaterDramaArtworkUrl from './assets/theater-drama.jpg'
import theaterShakespeareArtworkUrl from './assets/theater-shakespeare.jpg'
import techArtworkUrl from './assets/discovery-tech.jpg'
import techMeetupArtworkUrl from './assets/tech-meetup.jpg'
import techSummitArtworkUrl from './assets/tech-summit.jpg'
import techCloudArtworkUrl from './assets/tech-cloud.jpg'
import sportsCricketArtworkUrl from './assets/sports-cricket.jpg'
import sportsBadmintonArtworkUrl from './assets/sports-badminton.jpg'
import sportsFootballArtworkUrl from './assets/sports-football.jpg'

export const FALLBACK_EVENT_ARTWORK = arenaArtworkUrl

export const DISCOVERY_CATEGORIES: ReadonlyArray<{ label: string; value: string }> = [
  { label: 'All events', value: '' },
  { label: 'Concert', value: 'concert' },
  { label: 'Music', value: 'music' },
  { label: 'Comedy', value: 'comedy' },
  { label: 'Theater', value: 'theater' },
  { label: 'Tech', value: 'tech' },
  { label: 'Sports', value: 'sports' },
]

export interface EventArtworkContext {
  eventCode?: string | null
  eventName?: string | null
  eventId?: number | null
}

type CategoryKey = 'concert' | 'music' | 'comedy' | 'theater' | 'tech' | 'sports' | 'festival'

const CATEGORY_PATTERNS: ReadonlyArray<{ key: CategoryKey; pattern: RegExp }> = [
  { key: 'concert', pattern: /concert|rock|indie|live|tour|band/i },
  { key: 'music', pattern: /music|jazz|acoustic|symphony|classical|dj|electronic/i },
  { key: 'comedy', pattern: /comedy|standup|stand-up|improv|cabaret/i },
  { key: 'theater', pattern: /theater|theatre|drama|play|stage/i },
  { key: 'tech', pattern: /tech|meetup|conference|workshop|summit|ai|dev|hack/i },
  { key: 'sports', pattern: /sport|cricket|badminton|football|championship|match|tournament/i },
  { key: 'festival', pattern: /festival|arena|stadium|gala|carnival/i },
]

const CATEGORY_ARTWORK_POOLS: Record<CategoryKey, ReadonlyArray<string>> = {
  concert: [concertArtworkUrl, arenaArtworkUrl, concertCarnivalArtworkUrl, concertStadiumArtworkUrl],
  music: [
    musicArtworkUrl,
    musicAcousticArtworkUrl,
    musicClassicalArtworkUrl,
    musicSunsetArtworkUrl,
    musicJazzClubArtworkUrl,
  ],
  comedy: [theaterArtworkUrl, comedySpotlightArtworkUrl, comedyCellarArtworkUrl],
  theater: [theaterDramaArtworkUrl, theaterShakespeareArtworkUrl, theaterArtworkUrl],
  tech: [techArtworkUrl, techMeetupArtworkUrl, techSummitArtworkUrl, techCloudArtworkUrl],
  sports: [
    sportsCricketArtworkUrl,
    sportsBadmintonArtworkUrl,
    sportsFootballArtworkUrl,
    concertStadiumArtworkUrl,
  ],
  festival: [arenaArtworkUrl, concertCarnivalArtworkUrl, concertArtworkUrl],
}

const KEYWORD_ARTWORK_RULES: ReadonlyArray<{
  categories: ReadonlyArray<CategoryKey>
  pattern: RegExp
  artwork: string
}> = [
  {
    categories: ['concert', 'festival'],
    pattern: /DEMO-NEON-BEATS|\bneon\b/i,
    artwork: arenaArtworkUrl,
  },
  {
    categories: ['concert', 'festival'],
    pattern: /DEMO-MIDNIGHT-CARNIVAL|\bcarnival\b|\bboulder hills\b/i,
    artwork: concertCarnivalArtworkUrl,
  },
  {
    categories: ['concert', 'festival'],
    pattern: /\bstadium\b|\barena tour\b/i,
    artwork: concertStadiumArtworkUrl,
  },
  {
    categories: ['concert', 'festival'],
    pattern: /DEMO-DECCAN-INDIE|\bindie\b|\bdeccan\b/i,
    artwork: concertArtworkUrl,
  },
  {
    categories: ['music'],
    pattern: /DEMO-HYD-ACOUSTIC|\bacoustic\b|\bunplugged\b|\blamakaan\b/i,
    artwork: musicAcousticArtworkUrl,
  },
  {
    categories: ['music'],
    pattern: /DEMO-CLASSICAL-MUSIC|\bclassical\b|\bsitar\b|\bravindra\b|\bsymphony\b/i,
    artwork: musicClassicalArtworkUrl,
  },
  {
    categories: ['music'],
    pattern: /DEMO-SUNSET-SESSIONS|\bsunset\b|\bgolconda\b|\bcourtyard\b/i,
    artwork: musicSunsetArtworkUrl,
  },
  {
    categories: ['music'],
    pattern: /\bjazz club\b|\bblue note\b|\btrio\b/i,
    artwork: musicJazzClubArtworkUrl,
  },
  {
    categories: ['music'],
    pattern: /MUSIC001|\bmidnight music\b|\bjazz night\b/i,
    artwork: musicArtworkUrl,
  },
  {
    categories: ['comedy'],
    pattern: /DEMO-WEEKEND-COMEDY|\bweekend comedy\b|\bcomedy club\b/i,
    artwork: comedySpotlightArtworkUrl,
  },
  {
    categories: ['comedy'],
    pattern: /DEMO-STANDUP-SATURDAY|\bstand[\s-]?up\b|\bcellar\b|\bsaturday\b/i,
    artwork: comedyCellarArtworkUrl,
  },
  {
    categories: ['comedy'],
    pattern: /DEMO-LAUGH-LIVE|\blaugh\b/i,
    artwork: theaterArtworkUrl,
  },
  {
    categories: ['theater'],
    pattern: /DEMO-SHAKESPEARE-NIGHT|\bshakespeare\b|\belizabethan\b/i,
    artwork: theaterShakespeareArtworkUrl,
  },
  {
    categories: ['theater'],
    pattern: /DEMO-LAST-CURTAIN|\bcurtain\b|\bdrama\b|\bplay\b/i,
    artwork: theaterDramaArtworkUrl,
  },
  {
    categories: ['tech'],
    pattern: /DEMO-OPEN-SOURCE|\bopen[\s-]?source\b|\bmeetup\b|\bt-hub\b/i,
    artwork: techMeetupArtworkUrl,
  },
  {
    categories: ['tech'],
    pattern: /DEMO-DEVELOPER-SUMMIT|\bdeveloper\b|\bsummit\b/i,
    artwork: techSummitArtworkUrl,
  },
  {
    categories: ['tech'],
    pattern: /DEMO-CLOUD-ENGINEERING|\bcloud\b|\bengineering\b|\barchitecture\b/i,
    artwork: techCloudArtworkUrl,
  },
  {
    categories: ['tech'],
    pattern: /DEMO-AI-FUTURE|\bartificial intelligence\b|\bai\b/i,
    artwork: techArtworkUrl,
  },
  {
    categories: ['sports'],
    pattern: /DEMO-HYD-CRICKET|\bcricket\b|\bt20\b|\buppal\b/i,
    artwork: sportsCricketArtworkUrl,
  },
  {
    categories: ['sports'],
    pattern: /DEMO-BADMINTON-FINALS|\bbadminton\b|\bindoor\b/i,
    artwork: sportsBadmintonArtworkUrl,
  },
  {
    categories: ['sports'],
    pattern: /DEMO-CITY-FOOTBALL|\bfootball\b|\bsoccer\b|\bderby\b/i,
    artwork: sportsFootballArtworkUrl,
  },
]

function computeStableHash(seed: string): number {
  let hash = 2166136261
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function resolveCategoryKey(category: string): CategoryKey | null {
  const normalized = category.trim()
  if (normalized.length === 0) {
    return null
  }
  for (const entry of CATEGORY_PATTERNS) {
    if (entry.pattern.test(normalized)) {
      return entry.key
    }
  }
  return null
}

/**
 * Selects local photography using mapped category rules, semantic event matching for the
 * catalogue, and deterministic per-event hashing across category pools for newly created events.
 * Always keeps unmapped categories on FALLBACK_EVENT_ARTWORK across all views.
 */
export function resolveEventArtwork(category: string, context?: EventArtworkContext): string {
  const categoryKey = resolveCategoryKey(category)
  if (categoryKey === null) {
    return FALLBACK_EVENT_ARTWORK
  }

  const pool = CATEGORY_ARTWORK_POOLS[categoryKey]
  const code = typeof context?.eventCode === 'string' ? context.eventCode.trim() : ''
  const name = typeof context?.eventName === 'string' ? context.eventName.trim() : ''
  const idPart =
    typeof context?.eventId === 'number' && Number.isFinite(context.eventId)
      ? String(context.eventId)
      : ''

  if (code.length === 0 && name.length === 0 && idPart.length === 0) {
    return pool[0]
  }

  const semanticHaystack = `${code} ${name}`.trim()
  if (semanticHaystack.length > 0) {
    for (const rule of KEYWORD_ARTWORK_RULES) {
      if (rule.categories.includes(categoryKey) && rule.pattern.test(semanticHaystack)) {
        return rule.artwork
      }
    }
  }

  const hashSeed = `${categoryKey}|${code.toUpperCase()}|${name.toLowerCase()}|${idPart}`
  return pool[computeStableHash(hashSeed) % pool.length]
}
