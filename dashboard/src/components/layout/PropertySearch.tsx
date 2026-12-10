import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Building2, Check, Search, X } from 'lucide-react';
import { useProperties } from '../../hooks/usePricingRecords';
import { sameProperty, usePropertyFilter, type PropertyRef } from '../../hooks/propertyFilterContext';
import { propertyInitials, propertyPhoto } from '../../lib/propertyPhotos';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

interface Option extends PropertyRef {
  key: string;
  active: boolean;
}

const ALL = '__all__';

export const PropertyThumb: React.FC<{ name: string; size?: number }> = ({ name, size = 32 }) => {
  const photo = propertyPhoto(name);
  const style = { width: size, height: size };
  return photo
    ? <img src={photo} alt="" aria-hidden="true" style={style} className="shrink-0 rounded-lg object-cover" />
    : (
      <span aria-hidden="true" style={style} className="grid shrink-0 place-items-center rounded-lg bg-surface-hover text-[11px] font-bold text-ink-secondary">
        {propertyInitials(name)}
      </span>
    );
};

/**
 * Header search: find a property by name or city and narrow every page to it (the global property filter).
 * Ctrl/⌘+K opens it. "All properties" clears the filter.
 */
export const PropertySearch: React.FC = () => {
  const filter = usePropertyFilter();
  const properties = useProperties({ all: true });
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const options = useMemo<Option[]>(() => {
    const seen = new Set<string>();
    const list: Option[] = [];
    for (const p of properties.data) {
      const name = p.name.trim();
      if (!name) continue;
      const key = `${name.toLowerCase()}|${p.city.trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ key, name, city: p.city.trim(), active: p.active !== false });
    }
    return list.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  }, [properties.data]);

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = options.filter(o => words.every(w => `${o.name} ${o.city}`.toLowerCase().includes(w)));
    // "All properties" is offered while a filter is on and nothing is typed.
    return filter.selected && !words.length ? [ALL, ...found.map(o => o.key)] : found.map(o => o.key);
  }, [options, query, filter.selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuery('');
        setActive(0);
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const openSearch = () => { setQuery(''); setActive(0); setOpen(true); };
  const close = (restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  };
  const choose = (key: string) => {
    if (key === ALL) filter.clear();
    else {
      const option = options.find(o => o.key === key);
      if (option) filter.select({ name: option.name, city: option.city });
    }
    close();
  };

  const optionId = (key: string) => `${listId}-${key.replace(/[^a-z0-9]+/gi, '-')}`;
  const label = filter.selected ? filter.selected.name : 'Search properties…';

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={openSearch}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={filter.selected ? `Property: ${filter.selected.name}. Search properties` : 'Search properties'}
        className="header-search"
      >
        <Search aria-hidden="true" size={15} />
        <span className="hidden max-w-[12rem] truncate md:inline">{label}</span>
        <kbd className="hidden md:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close search" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => close()} />
          <div role="dialog" aria-label="Search properties" className="popover absolute right-0 top-11 z-50 w-[min(92vw,380px)] p-2">
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={matches[active] ? optionId(matches[active]) : undefined}
              aria-label="Search properties"
              placeholder="Type a property or city…"
              className="input"
              value={query}
              onChange={event => { setQuery(event.target.value); setActive(0); }}
              onKeyDown={event => {
                if (event.key === 'Escape') { event.preventDefault(); close(); }
                else if (event.key === 'ArrowDown') { event.preventDefault(); setActive(i => Math.min(i + 1, matches.length - 1)); }
                else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
                else if (event.key === 'Enter' && matches[active]) { event.preventDefault(); choose(matches[active]); }
              }}
            />
            <ul id={listId} role="listbox" aria-label="Properties" className="mt-2 max-h-80 overflow-y-auto">
              {matches.map((key, index) => {
                const highlighted = index === active;
                const rowClass = `flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 ${highlighted ? 'bg-surface-hover' : ''}`;
                if (key === ALL) {
                  return (
                    <li key={key} id={optionId(key)} role="option" aria-selected={highlighted} onMouseEnter={() => setActive(index)} onClick={() => choose(key)} className={rowClass}>
                      <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-hover text-ink-secondary"><X size={15} /></span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink-primary">All properties</span>
                        <span className="block text-xs text-ink-muted">Clear the property filter</span>
                      </span>
                    </li>
                  );
                }
                const option = options.find(o => o.key === key);
                if (!option) return null;
                const current = !!filter.selected && sameProperty(option.name, option.city, filter.selected);
                return (
                  <li key={key} id={optionId(key)} role="option" aria-selected={highlighted} onMouseEnter={() => setActive(index)} onClick={() => choose(key)} className={rowClass}>
                    <PropertyThumb name={option.name} />
                    <span className="option-text min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink-primary">{option.name}</span>
                      <span className="block text-xs text-ink-muted">{option.city || 'City not set'}{option.active ? '' : ' · inactive'}</span>
                    </span>
                    {current && <Check aria-label="Selected" size={16} className="shrink-0 text-brand" />}
                  </li>
                );
              })}
              {properties.loading && options.length === 0 && <li className="px-3 py-2 text-sm text-ink-muted">Loading properties…</li>}
              {!properties.loading && properties.error && options.length === 0 && (
                <li className="px-3 py-2 text-sm text-ink-muted">Could not load properties. Try again in a minute.</li>
              )}
              {!properties.loading && !properties.error && matches.length === 0 && (
                <li className="flex items-center gap-2 px-3 py-2 text-sm text-ink-muted">
                  <Building2 aria-hidden="true" size={15} /> No property matches “{query}”.
                </li>
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
};
