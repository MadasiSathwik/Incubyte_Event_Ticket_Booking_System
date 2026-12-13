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
  'mt-1.5 block w-full min-w-0 rounded-xl border border-slate-700/80 bg-[#080B14]/85 px-3 py-2 text-base text-[#F8FAFC] placeholder:text-[#94A3B8]/65 transition-colors duration-150 hover:border-slate-500/80 focus:border-[#6D4AFF] focus:bg-[#101525] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/70 sm:text-sm'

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
 * Integrated pill search bar with expandable advanced Filters panel, interactive category chips,
 * active filter tokens, and Clear filters trigger.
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
        <div className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-[#101525] p-1.5 shadow-[0_18px_48px_-20px_rgba(8,11,20,0.9)] transition-all duration-150 focus-within:border-[#6D4AFF]/75 focus-within:shadow-[0_18px_48px_-18px_rgba(109,74,255,0.35)] sm:flex-row sm:items-center sm:rounded-full sm:pl-4">
          <div className="flex min-w-0 flex-1 items-center gap-3 px-2.5 sm:px-0">
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
              className="shrink-0 text-[#A78BFA]"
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
              className="w-full min-w-0 bg-transparent py-2 text-base text-[#F8FAFC] placeholder:text-[#94A3B8] focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex items-center gap-2 sm:shrink-0">
            <button
              type="button"
              aria-expanded={isFiltersOpen}
              aria-controls="event-advanced-filters"
              onClick={() => setIsFiltersOpen((prev) => !prev)}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] sm:flex-none sm:rounded-full ${
                isFiltersOpen || activeAdvancedCount > 0
                  ? 'bg-[#1C2440] text-[#F8FAFC] ring-1 ring-[#A78BFA]/55'
                  : 'bg-[#161C30] text-[#A3ADC2] hover:bg-[#1C2440] hover:text-[#F8FAFC]'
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
                className="text-[#A78BFA]"
              >
                <path d="M4 6h16M7 12h10M10 18h4" strokeLinecap="round" />
              </svg>
              <span>Filters</span>
              {activeAdvancedCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#22D3EE] px-1 text-[10px] font-bold text-[#080B14]">
                  {activeAdvancedCount}
                </span>
              )}
            </button>

            <button
              type="submit"
              className="btn-primary-gradient inline-flex flex-1 items-center justify-center rounded-xl px-6 py-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] sm:flex-none sm:rounded-full"
            >
              Search
            </button>
          </div>
        </div>

        {isFiltersOpen && (
          <div
            id="event-advanced-filters"
            className="auth-panel-switch grid grid-cols-1 gap-3.5 rounded-2xl border border-white/10 bg-[#161C30] p-4 shadow-[0_18px_48px_-24px_rgba(8,11,20,0.9)] sm:grid-cols-2 lg:grid-cols-3 lg:p-5"
          >
            {ADVANCED_FILTER_FIELDS.map((field) => (
              <div key={field.key} className="min-w-0">
                <label htmlFor={field.id} className="block text-xs font-medium text-[#A3ADC2]">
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
            className="rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-3.5 py-2.5 text-sm text-[#FECDD3]"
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
                className={`inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] focus-visible:ring-offset-2 focus-visible:ring-offset-[#080B14] ${
                  isSelected
                    ? 'btn-primary-gradient ring-1 ring-[#A78BFA]/60'
                    : 'border border-white/[0.08] bg-[#161C30] text-[#A3ADC2] hover:border-[#A78BFA]/35 hover:bg-[#1C2440] hover:text-[#F8FAFC]'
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
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.06] bg-[#101525] px-4 py-2.5"
        >
          <span className="text-xs font-medium text-[#94A3B8]">Active:</span>
          {activeBadges.map((badge) => (
            <button
              key={badge.key}
              type="button"
              aria-label={`Remove ${badge.label} filter`}
              onClick={() => onRemoveFilter(badge.key)}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#6D4AFF]/45 bg-[#1C2440] px-3 py-1 text-xs font-medium text-[#F8FAFC] transition-colors duration-150 hover:border-[#22D3EE]/60 hover:bg-[#6D4AFF]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
            >
              <span>
                {badge.label}: {badge.value}
              </span>
              <span aria-hidden="true" className="text-[#A78BFA]">
                ×
              </span>
            </button>
          ))}
          {!hideClearInActiveBar && (
            <button
              type="button"
              onClick={onClearFilters}
              className="ml-auto text-xs font-semibold text-[#22D3EE] underline decoration-[#22D3EE]/45 underline-offset-4 transition-colors duration-150 hover:text-[#A78BFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
            >
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  )
}
