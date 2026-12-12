import concertArtworkUrl from './assets/discovery-concert.jpg'
import arenaArtworkUrl from './assets/discovery-arena.jpg'
import musicArtworkUrl from './assets/discovery-music.jpg'
import techArtworkUrl from './assets/discovery-tech.jpg'
import theaterArtworkUrl from './assets/discovery-theater.jpg'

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

const CATEGORY_ARTWORK_RULES: ReadonlyArray<{ pattern: RegExp; artwork: string }> = [
  { pattern: /concert|rock|indie|live|tour|band/i, artwork: concertArtworkUrl },
  { pattern: /music|jazz|acoustic|symphony|classical|dj|electronic/i, artwork: musicArtworkUrl },
  { pattern: /tech|meetup|conference|workshop|summit|ai|dev|hack/i, artwork: techArtworkUrl },
  { pattern: /comedy|standup|stand-up|theater|theatre|drama|cabaret|play/i, artwork: theaterArtworkUrl },
  { pattern: /sport|festival|arena|championship|stadium|gala/i, artwork: arenaArtworkUrl },
]

/**
 * Selects category-specific local poster photography, always falling back to reliable bundled arena artwork.
 */
export function resolveEventArtwork(category: string): string {
  const normalized = category.trim()
  if (normalized.length > 0) {
    for (const rule of CATEGORY_ARTWORK_RULES) {
      if (rule.pattern.test(normalized)) {
        return rule.artwork
      }
    }
  }
  return FALLBACK_EVENT_ARTWORK
}

