import { useMemo, useState } from 'react';
import { Building2, Check, ExternalLink, Link2, Pencil, Plus, Power, Search, X } from 'lucide-react';
import { DataStateBadge } from '../components/ui/DataStateBadge';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';
import { SiteRatings } from '../components/simple/SiteRatings';
import { housrRatingIndex, ratingsOf } from '../lib/ratings';
import { useProperties, type PropertyView } from '../hooks/usePricingRecords';
import { propertyService } from '../services/propertyService';
import { useReviews } from '../hooks/useReviews';
import { PropertyReviews } from '../components/reviews/PropertyReviews';
import { DownloadButton } from '../components/ui/DownloadButton';
import { csvFileName, downloadCsv, istDateTime, type CsvColumn } from '../lib/csv';

type LinkKey = 'housrUrl' | 'mmtUrl' | 'goibiboUrl';
type Links = Record<LinkKey, string>;

const PLATFORMS: Array<{ key: LinkKey; label: string; ota: 'housr' | 'makemytrip' | 'goibibo'; hosts: RegExp; example: string }> = [
  { key: 'housrUrl', label: 'Housr', ota: 'housr', hosts: /(^|\.)(housrstays\.com|ipms247\.com|letsbook\.me)$/i, example: 'https://housrstays.com/…' },
  { key: 'mmtUrl', label: 'MakeMyTrip', ota: 'makemytrip', hosts: /(^|\.)makemytrip\.com$/i, example: 'https://www.makemytrip.com/hotels/…' },
  { key: 'goibiboUrl', label: 'Goibibo', ota: 'goibibo', hosts: /(^|\.)goibibo\.com$/i, example: 'https://www.goibibo.com/hotels/…' }
];

const EXPORT_COLUMNS: CsvColumn<PropertyView>[] = [
  { header: 'Property', value: p => p.name },
  { header: 'City', value: p => p.city },
  { header: 'Active', value: p => (p.active === null ? 'Unknown' : p.active ? 'Yes' : 'No') },
  { header: 'Housr link', value: p => p.housrUrl },
  { header: 'MakeMyTrip link', value: p => p.mmtUrl },
  { header: 'Goibibo link', value: p => p.goibiboUrl },
  { header: 'Created (IST)', value: p => istDateTime(p.createdAt) },
  { header: 'Updated (IST)', value: p => istDateTime(p.updatedAt) }
];

const EMPTY_LINKS: Links = { housrUrl: '', mmtUrl: '', goibiboUrl: '' };

/** Returns an error message, or null when the link is empty or valid for that platform. */
function linkError(value: string, platform: (typeof PLATFORMS)[number]): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'Not a valid link. Paste the full address starting with https://';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Link must start with https://';
  if (!platform.hosts.test(url.hostname)) return `This doesn't look like a ${platform.label} link.`;
  return null;
}

/** Host to show for a saved link; null when the stored value is not an http(s) URL (e.g. hand-edited in the sheet). */
function linkHost(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

function linksOf(property: PropertyView): Links {
  return {
    housrUrl: property.housrUrl ?? '',
    mmtUrl: property.mmtUrl ?? '',
    goibiboUrl: property.goibiboUrl ?? ''
  };
}

function LinkFields({ value, onChange, idPrefix }: { value: Links; onChange: (next: Links) => void; idPrefix: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {PLATFORMS.map(platform => {
        const error = linkError(value[platform.key], platform);
        const id = `${idPrefix}-${platform.key}`;
        return (
          <div key={platform.key} className="field">
            <label htmlFor={id} className="label flex items-center gap-2">
              <span className="ota-dot" data-ota={platform.ota} /> {platform.label} link
            </label>
            <input
              id={id}
              type="url"
              inputMode="url"
              className="input"
              placeholder={platform.example}
              value={value[platform.key]}
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={event => onChange({ ...value, [platform.key]: event.target.value })}
            />
            {error && <p id={`${id}-error`} className="error-text">{error}</p>}
          </div>
        );
      })}
    </div>
  );
}

const hasErrors = (links: Links) => PLATFORMS.some(platform => linkError(links[platform.key], platform));

export const PropertyManagement: React.FC = () => {
  const request = useProperties();
  const reviews = useReviews();
  const stars = useMemo(() => housrRatingIndex(reviews.ratings), [reviews.ratings]);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'all' | 'missing' | 'complete' | 'inactive'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [formData, setFormData] = useState({ name: '', city: '' });
  const [newLinks, setNewLinks] = useState<Links>(EMPTY_LINKS);
  const [editing, setEditing] = useState<{ id: string; links: Links } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const all = request.data;
  const coverage = useMemo(() => PLATFORMS.map(platform => ({
    ...platform,
    count: all.filter(property => property.active !== false && property[platform.key]).length
  })), [all]);
  const activeCount = all.filter(property => property.active !== false).length;

  const properties = useMemo(() => all
    .filter(property => `${property.name} ${property.city}`.toLowerCase().includes(search.trim().toLowerCase()))
    .filter(property => {
      const linkCount = PLATFORMS.filter(platform => property[platform.key]).length;
      if (view === 'missing') return property.active !== false && linkCount < PLATFORMS.length;
      if (view === 'complete') return linkCount === PLATFORMS.length;
      if (view === 'inactive') return property.active === false;
      return property.active !== false;
    })
    .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || a.name.localeCompare(b.name)), [all, search, view]);

  const handleAddProperty = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = { name: formData.name.trim(), city: formData.city.trim() };
    if (!data.name || !data.city) {
      setMessage({ tone: 'danger', text: 'Enter both a property name and a city.' });
      return;
    }
    if (hasErrors(newLinks)) {
      setMessage({ tone: 'danger', text: 'Fix the highlighted links first.' });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const result = await propertyService.createProperty(data);
      if (!result.ok) {
        setMessage({ tone: 'danger', text: result.message });
        return;
      }
      const links = Object.fromEntries(Object.entries(newLinks).map(([key, value]) => [key, value.trim()])) as Links;
      if (result.id && Object.values(links).some(Boolean)) {
        const linkResult = await propertyService.updateProperty(result.id, links);
        if (!linkResult.ok) {
          setMessage({ tone: 'danger', text: `Property created, but links could not be saved: ${linkResult.message}` });
          await request.retry();
          return;
        }
      }
      setShowAddForm(false);
      setFormData({ name: '', city: '' });
      setNewLinks(EMPTY_LINKS);
      setMessage({ tone: 'success', text: `${data.name} added.` });
      await request.retry();
    } finally {
      setSubmitting(false);
    }
  };

  const saveLinks = async () => {
    if (!editing) return;
    if (hasErrors(editing.links)) {
      setMessage({ tone: 'danger', text: 'Fix the highlighted links first.' });
      return;
    }
    setBusyId(editing.id);
    setMessage(null);
    try {
      const links = Object.fromEntries(Object.entries(editing.links).map(([key, value]) => [key, value.trim()])) as Links;
      const result = await propertyService.updateProperty(editing.id, links);
      if (!result.ok) {
        setMessage({ tone: 'danger', text: result.message });
        return;
      }
      setEditing(null);
      setMessage({ tone: 'success', text: 'Links saved.' });
      await request.retry();
    } finally {
      setBusyId(null);
    }
  };

  const toggleActive = async (property: PropertyView) => {
    const verb = property.active ? 'Deactivate' : 'Activate';
    if (!window.confirm(`${verb} ${property.name}? ${property.active ? 'It stops being collected but its history is kept.' : ''}`)) return;
    setBusyId(property.id);
    setMessage(null);
    try {
      const result = await propertyService.togglePropertyActive(property.id);
      setMessage({ tone: result.ok ? 'success' : 'danger', text: result.message });
      if (result.ok) await request.retry();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-content space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Summary */}
      <section className="hero rise p-6 sm:p-8" aria-labelledby="portfolio-heading">
        <div className="relative z-10 grid gap-6 lg:grid-cols-[1fr_1.3fr] lg:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">Property portfolio</p>
            <h2 id="portfolio-heading" className="mt-2 text-2xl font-extrabold sm:text-3xl">
              {activeCount} active {activeCount === 1 ? 'property' : 'properties'}
            </h2>
            <p className="mt-2 max-w-md text-sm text-white/75">
              Each property needs its Housr, MakeMyTrip and Goibibo link so prices can be collected automatically every night.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {coverage.map(item => {
              const pct = activeCount ? Math.round((item.count / activeCount) * 100) : 0;
              return (
                <div key={item.key} className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm transition-colors hover:bg-white/15">
                  <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/70">
                    <span className="ota-dot" data-ota={item.ota} /> {item.label} links
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{item.count}<span className="text-sm font-medium text-white/60"> / {activeCount}</span></p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/15">
                    <div className="h-full rounded-full bg-white transition-[width] duration-700" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Toolbar */}
      <section className="rounded-lg border border-line bg-surface-1 p-4 shadow-sm sm:p-5" aria-label="Property tools">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search properties</span>
              <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input type="search" className="input h-10 w-64 rounded-full pl-9" placeholder="Search name or city" value={search} onChange={event => setSearch(event.target.value)} />
            </label>
            {([
              ['all', 'Active'],
              ['missing', 'Missing links'],
              ['complete', 'All 3 links'],
              ['inactive', 'Inactive']
            ] as const).map(([key, label]) => (
              <button key={key} type="button" className="chip" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
            <DownloadButton
              rowCount={properties.length}
              title="The properties shown below, with their links"
              onDownload={() => downloadCsv(
                csvFileName('properties', view === 'all' ? 'active' : view, search.trim() && 'search'),
                EXPORT_COLUMNS,
                properties
              )}
            />
            <button type="button" className="btn btn-primary" onClick={() => setShowAddForm(value => !value)} aria-expanded={showAddForm}>
              <Plus aria-hidden="true" size={16} /> Add property
            </button>
          </div>
        </div>

        {message && (
          <p className="mt-4 flex items-center justify-between gap-3 rounded-xl border p-3 text-sm" role={message.tone === 'danger' ? 'alert' : 'status'}
            style={{
              color: `var(--${message.tone}-fg)`,
              background: `var(--${message.tone}-bg)`,
              borderColor: `var(--${message.tone}-border)`
            }}>
            {message.text}
            <button type="button" className="icon-btn h-7 w-7" onClick={() => setMessage(null)} aria-label="Dismiss message"><X aria-hidden="true" size={14} /></button>
          </p>
        )}
        {request.error && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border p-3 text-sm" role="alert"
            style={{ color: 'var(--danger-fg)', background: 'var(--danger-bg)', borderColor: 'var(--danger-border)' }}>
            Properties could not be loaded.
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void request.retry()}>Retry</button>
          </div>
        )}

        {showAddForm && (
          <form onSubmit={handleAddProperty} className="rise mt-5 space-y-4 rounded-2xl border border-line bg-[var(--bg-hover)] p-5">
            <h3 className="text-md font-bold text-ink-primary">New property</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="field">
                <label htmlFor="new-name" className="label">Property name</label>
                <input id="new-name" required className="input" placeholder="Housr …" value={formData.name}
                  onChange={event => setFormData(current => ({ ...current, name: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="new-city" className="label">City</label>
                <input id="new-city" required className="input" placeholder="Hyderabad" value={formData.city}
                  onChange={event => setFormData(current => ({ ...current, city: event.target.value }))} />
              </div>
            </div>
            <LinkFields idPrefix="new" value={newLinks} onChange={setNewLinks} />
            <p className="help">Links are optional now — you can add them later.</p>
            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary" disabled={submitting} aria-busy={submitting}>Create property</button>
              <button type="button" className="btn btn-secondary" onClick={() => setShowAddForm(false)}>Cancel</button>
            </div>
          </form>
        )}
      </section>

      {/* Property cards */}
      {request.loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-48 rounded-lg" />)}
        </div>
      ) : properties.length === 0 ? (
        <div className="state rounded-lg border border-dashed border-line bg-surface-1">
          <Building2 aria-hidden="true" size={28} />
          <p className="state-title">{all.length === 0 ? 'No properties yet' : 'No properties match'}</p>
          <p className="text-sm">{all.length === 0 ? 'Add your first property to start collecting prices.' : 'Try another search or filter.'}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {properties.map(property => {
            const isEditing = editing?.id === property.id;
            const linkCount = PLATFORMS.filter(platform => property[platform.key]).length;
            const inactive = property.active === false;
            return (
              <article
                key={property.id || property.name}
                className={`lift rise relative flex flex-col overflow-hidden rounded-lg border bg-surface-1 p-5 shadow-sm ${isEditing ? 'border-[var(--action-bg)] md:col-span-2 2xl:col-span-3' : 'border-line'} ${inactive ? 'opacity-70' : ''}`}
              >
                {!isEditing && <PropertyPhoto name={property.name || 'Housr'} className="card-cover" />}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {isEditing && <PropertyPhoto name={property.name || 'Housr'} variant="avatar" className="h-11 w-11 rounded-2xl" />}
                    <div className="min-w-0">
                      <h3 className="truncate text-md font-bold text-ink-primary">{property.name || 'Unnamed property'}</h3>
                      <p className="text-xs text-ink-muted">{property.city || 'No city'}</p>
                      <SiteRatings ratings={ratingsOf(stars, property.name || '')} />
                    </div>
                  </div>
                  <span className="badge shrink-0" data-tone={inactive ? 'neutral' : linkCount === 3 ? 'success' : linkCount === 0 ? 'danger' : 'warning'}>
                    {inactive ? 'Inactive' : `${linkCount}/3 links`}
                  </span>
                </div>

                {isEditing ? (
                  <div className="mt-5 space-y-4">
                    <LinkFields idPrefix={`edit-${property.id}`} value={editing.links} onChange={links => setEditing({ id: property.id, links })} />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn btn-primary" onClick={() => void saveLinks()} disabled={busyId === property.id} aria-busy={busyId === property.id}>
                        <Check aria-hidden="true" size={16} /> Save links
                      </button>
                      <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <ul className="mt-4 space-y-2">
                    {PLATFORMS.map(platform => {
                      const url = property[platform.key];
                      const host = url ? linkHost(url) : null;
                      return (
                        <li key={platform.key} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-hover)] px-3 py-2">
                          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink-secondary">
                            <span className="ota-dot" data-ota={platform.ota} /> {platform.label}
                          </span>
                          {url && host ? (
                            <a href={url} target="_blank" rel="noopener noreferrer"
                              className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--action-text)] hover:underline"
                              title={url}>
                              <span className="truncate max-w-[180px]">{host}</span>
                              <ExternalLink aria-hidden="true" size={13} className="shrink-0" />
                            </a>
                          ) : url ? (
                            <span className="truncate text-xs font-semibold text-[var(--danger-fg)]" title={url}>Invalid link · edit to fix</span>
                          ) : (
                            <span className="flex items-center gap-1 text-xs text-ink-muted"><Link2 aria-hidden="true" size={13} /> Not added</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {!isEditing && <PropertyReviews snapshots={reviews.byProperty(property.name)} />}

                {!isEditing && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                    <button type="button" className="btn btn-secondary btn-sm" disabled={!property.id}
                      onClick={() => setEditing({ id: property.id, links: linksOf(property) })}>
                      <Pencil aria-hidden="true" size={14} /> {linkCount ? 'Edit links' : 'Add links'}
                    </button>
                    {property.active !== null && property.id && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleActive(property)} disabled={busyId === property.id}>
                        <Power aria-hidden="true" size={14} /> {property.active ? 'Deactivate' : 'Activate'}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
