import { X } from 'lucide-react';
import { usePropertyFilter } from '../../hooks/propertyFilterContext';
import { PAGES, type PageId } from '../../lib/pageMeta';
import { PropertyThumb } from './PropertySearch';

/** Pages that show something about one property, in the order a property manager reads them. */
const PROPERTY_PAGES: PageId[] = ['overview', 'pricing', 'intelligence', 'compsets', 'analytics', 'ratings', 'management', 'logs'];

interface PropertyFilterBarProps {
  currentPage: PageId;
  onPageChange: (page: PageId) => void;
}

/** Shown under the header while a property is chosen: what is filtered, quick links to its pages, and a way out. */
export const PropertyFilterBar: React.FC<PropertyFilterBarProps> = ({ currentPage, onPageChange }) => {
  const { selected, clear } = usePropertyFilter();
  if (!selected) return null;

  return (
    <section
      aria-label="Property filter"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface-1 px-4 py-2.5 sm:px-6 lg:px-8"
    >
      <div className="flex min-w-0 items-center gap-3">
        <PropertyThumb name={selected.name} size={36} />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Showing only</p>
          <p className="truncate text-sm font-bold text-ink-primary">
            {selected.name}{selected.city && <span className="font-medium text-ink-secondary"> · {selected.city}</span>}
          </p>
        </div>
      </div>
      <nav aria-label={`Pages for ${selected.name}`} className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {PROPERTY_PAGES.map(id => (
          <button
            key={id}
            type="button"
            className="chip"
            aria-pressed={currentPage === id}
            aria-current={currentPage === id ? 'page' : undefined}
            onClick={() => onPageChange(id)}
          >
            {PAGES[id].label}
          </button>
        ))}
      </nav>
      <button type="button" className="chip" onClick={clear} aria-label="Show all properties">
        <X aria-hidden="true" size={14} /> All properties
      </button>
    </section>
  );
};
