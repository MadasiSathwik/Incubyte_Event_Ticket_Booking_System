import { type FormEvent, useState } from 'react'
import { DISCOVERY_CATEGORIES } from './eventArtwork'

export interface EventSearchFilters {
  name: string
  venue: string
  category: string
  date_from: string
  date_to: string
  min_price: string
  max_price: string
}

const ADVANCED_INPUT_CLASS_NAME =
  'mt-1.5 block w-full min-w-0 rounded-xl border border-white/12 bg-[#09080f] px-3 py-2 text-base text-white placeholder:text-zinc-500 transition-colors duration-150 focus:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:text-sm'

const ADVANCED_FILTER_FIELDS: ReadonlyArray<{
  key: Exclude<keyof EventSearchFilters, 'name'>
  id: string
  label: string
  type: 'text' | 'date' | 'number'
  placeholder?: string
  min?: string
  step?: string
  inputMode?: 'decimal'
}> = [
  {
    key: 'venue',
    id: 'event-venue-search',
    label: 'Venue',
    type: 'text',
    placeholder: 'Any venue',
  },
  {
    key: 'category',
    id: 'event-category-search',
    label: 'Category',
    type: 'text',
    placeholder: 'Any category',
  },
  {
    key: 'date_from',
    id: 'event-date-from-search',
    label: 'From date',
    type: 'date',
  },
  {
    key: 'date_to',
    id: 'event-date-to-search',
    label: 'To date',
    type: 'date',
  },
  {
    key: 'min_price',
    id: 'event-min-price-search',
    label: 'Minimum price',
    type: 'number',
    min: '0',
    step: '0.01',
    inputMode: 'decimal',
    placeholder: '0.00',
  },
  {
    key: 'max_price',
    id: 'event-max-price-search',
    label: 'Maximum price',
    type: 'number',
    min: '0',
    step: '0.01',
    inputMode: 'decimal',
    placeholder: '0.00',
  },
]

const ACTIVE_FILTER_LABELS: Record<keyof EventSearchFilters, string> = {
  name: 'Search',
  venue: 'Venue',
  category: 'Category',
  date_from: 'From',
  date_to: 'To',
  min_price: 'Min price',
  max_price: 'Max price',
}

function CategoryShortcutIcon({ category }: { category: string }) {
  const sharedProps = {
    viewBox: '0 0 24 24',
    width: 15,
    height: 15,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }

  switch (category) {
    case 'concert':
      return (
        <svg {...sharedProps}>
          <path d="M12 2v4M4.9 4.9l2.8 2.8M19.1 4.9l-2.8 2.8" />
          <path d="M8 21l4-11 4 11M9.5 16h5" />
        </svg>
      )
    case 'music':
      return (
        <svg {...sharedProps}>
          <path d="M9 18V5l11-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="17" cy="16" r="3" />
        </svg>
      )
    case 'comedy':
      return (
        <svg {...sharedProps}>
          <rect x="9" y="2" width="6" height="11" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
        </svg>
      )
    case 'theater':
      return (
        <svg {...sharedProps}>
          <path d="M4 5c0-1 .8-2 2-2h12c1.2 0 2 1 2 2v7c0 4.5-3.5 8-8 8s-8-3.5-8-8V5Z" />
          <path d="M9 10h.01M15 10h.01M9.5 14a3.5 3.5 0 0 0 5 0" />
        </svg>
      )
    case 'tech':
      return (
        <svg {...sharedProps}>
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4" />
        </svg>
      )
    case 'sports':
      return (
        <svg {...sharedProps}>
          <path d="M6 4h12v5a6 6 0 0 1-12 0V4Z" />
          <path d="M6 6H4a2 2 0 0 0 0 4h2M18 6h2a2 2 0 0 1 0 4h-2M12 15v5M8 20h8" />
        </svg>
      )
    default:
      return (
        <svg {...sharedProps}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      )
  }
}

interface EventSearchControlsProps {
  filterInputs: EventSearchFilters
  activeFilters: EventSearchFilters
  validationError: string | null
  hideClearInActiveBar?: boolean
  onFilterInputChange: (key: keyof EventSearchFilters, value: string) => void
  onSearchSubmit: (event: FormEvent<HTMLFormElement>) => void
  onSelectCategory: (category: string) => void
  onRemoveFilter: (key: keyof EventSearchFilters) => void
  onClearFilters: () => void
}

/**
 * Integrated floating pill search bar with expandable Filters drawer, horizontal icon
 * category navigation, active filter chips, and Clear filters trigger.
 */
export default function EventSearchControls({
  filterInputs,
  activeFilters,
  validationError,
  hideClearInActiveBar = false,
  onFilterInputChange,
  onSearchSubmit,
  onSelectCategory,
  onRemoveFilter,
  onClearFilters,
}: EventSearchControlsProps) {
  const [isFiltersOpen, setIsFiltersOpen] = useState(false)

  const activeBadges = (Object.entries(activeFilters) as Array<[keyof EventSearchFilters, string]>)
    .filter(([, value]) => value.length > 0)
    .map(([key, value]) => ({
      key,
      label: ACTIVE_FILTER_LABELS[key],
      value,
    }))

  const activeAdvancedCount = activeBadges.filter((badge) => badge.key !== 'name').length
  const selectedCategoryNormalized = activeFilters.category.trim().toLowerCase()

  return (
    <div className="space-y-4">
      <form
        aria-label="Search upcoming events"
        onSubmit={onSearchSubmit}
        className="space-y-3"
      >
        <div className="flex flex-col gap-2 rounded-2xl border border-white/12 bg-[#151221]/90 p-1.5 shadow-[0_16px_44px_-18px_rgba(0,0,0,0.9)] transition-colors duration-150 focus-within:border-amber-400/70 sm:flex-row sm:items-center sm:rounded-full sm:pl-4">
          <div className="flex min-w-0 flex-1 items-center gap-3 px-2 sm:px-0">
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
              className="shrink-0 text-zinc-400"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" strokeLinecap="round" />
            </svg>
            <label htmlFor="event-name-search" className="sr-only">
              Event name
            </label>
            <input
              id="event-name-search"
              name="name"
              type="text"
              value={filterInputs.name}
              onChange={(changeEvent) => onFilterInputChange('name', changeEvent.target.value)}
              placeholder="Search upcoming events by name…"
              className="w-full min-w-0 bg-transparent py-2 text-base text-white placeholder:text-zinc-400 focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex items-center gap-2 sm:shrink-0">
            <button
              type="button"
              aria-expanded={isFiltersOpen}
              aria-controls="event-advanced-filters"
              onClick={() => setIsFiltersOpen((prev) => !prev)}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold tracking-wide uppercase transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 sm:flex-none sm:rounded-full ${
                isFiltersOpen || activeAdvancedCount > 0
                  ? 'bg-fuchsia-500/20 text-fuchsia-200 ring-1 ring-fuchsia-400/50'
                  : 'bg-white/6 text-zinc-200 hover:bg-white/12 hover:text-white'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M4 6h16M7 12h10M10 18h4" strokeLinecap="round" />
              </svg>
              <span>Filters</span>
              {activeAdvancedCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-[#09080f]">
                  {activeAdvancedCount}
                </span>
              )}
            </button>

            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center rounded-xl bg-amber-400 px-6 py-2 text-xs font-bold tracking-wider text-[#09080f] uppercase transition-[background-color,transform] duration-150 hover:bg-amber-300 active:translate-y-px active:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 sm:flex-none sm:rounded-full"
            >
              Search
            </button>
          </div>
        </div>

        {isFiltersOpen && (
          <div
            id="event-advanced-filters"
            className="auth-panel-switch grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#14111f] p-4 sm:grid-cols-2 lg:grid-cols-3 lg:p-5"
          >
            {ADVANCED_FILTER_FIELDS.map((field) => (
              <div key={field.key} className="min-w-0">
                <label htmlFor={field.id} className="block text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                  {field.label}
                </label>
                <input
                  id={field.id}
                  name={field.key}
                  type={field.type}
                  min={field.min}
                  step={field.step}
                  inputMode={field.inputMode}
                  value={filterInputs[field.key]}
                  onChange={(changeEvent) => onFilterInputChange(field.key, changeEvent.target.value)}
                  placeholder={field.placeholder}
                  className={ADVANCED_INPUT_CLASS_NAME}
                />
              </div>
            ))}
          </div>
        )}

        {validationError !== null && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-950/45 px-3.5 py-2.5 text-sm text-rose-200"
          >
            {validationError}
          </div>
        )}
      </form>

      <div className="flex items-center justify-between gap-4">
        <div
          role="group"
          aria-label="Category shortcuts"
          className="flex max-w-full items-center gap-2 overflow-x-auto pb-1"
        >
          {DISCOVERY_CATEGORIES.map((shortcut) => {
            const isSelected = selectedCategoryNormalized === shortcut.value
            return (
              <button
                key={shortcut.label}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectCategory(shortcut.value)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold tracking-wide transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#09080f] ${
                  isSelected
                    ? 'bg-gradient-to-r from-fuchsia-500/30 via-violet-500/25 to-amber-400/25 text-white ring-1 ring-amber-400/70'
                    : 'bg-white/6 text-zinc-300 hover:bg-white/12 hover:text-white'
                }`}
              >
                <CategoryShortcutIcon category={shortcut.value} />
                <span>{shortcut.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {activeBadges.length > 0 && (
        <div
          aria-label="Active filters"
          className="flex flex-wrap items-center gap-2 rounded-xl bg-white/4 px-3.5 py-2.5"
        >
          <span className="text-[11px] font-semibold tracking-[0.16em] text-zinc-400 uppercase">
            Active:
          </span>
          {activeBadges.map((badge) => (
            <button
              key={badge.key}
              type="button"
              aria-label={`Remove ${badge.label} filter`}
              onClick={() => onRemoveFilter(badge.key)}
              className="inline-flex items-center gap-1.5 rounded-full border border-fuchsia-400/40 bg-fuchsia-500/15 px-3 py-1 text-xs font-medium text-fuchsia-100 transition-colors duration-150 hover:border-amber-300 hover:bg-fuchsia-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <span>
                {badge.label}: {badge.value}
              </span>
              <span aria-hidden="true" className="text-fuchsia-200/80">
                ×
              </span>
            </button>
          ))}
          {!hideClearInActiveBar && (
            <button
              type="button"
              onClick={onClearFilters}
              className="ml-auto text-xs font-semibold text-amber-300 underline decoration-amber-400/45 underline-offset-4 transition-colors duration-150 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  )
}
