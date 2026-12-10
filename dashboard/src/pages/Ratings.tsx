import { useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import {
  ArrowDown, ArrowLeft, ArrowUp, Building2, ChevronRight, Download, MapPin, MessageSquareText,
  Search, Star, ThumbsDown, ThumbsUp, TrendingUp
} from 'lucide-react';
import { useReviewHistory } from '../hooks/useReviewHistory';
import { useReviews } from '../hooks/useReviews';
import { useProperties } from '../hooks/usePricingRecords';
import {
  currentRatings, entityRows, filterReviews, newRatings, ratingTrend, starStats, summarizeByPeriod, travellerMix,
  normalizeHistory, normalizeLog, reviewDay, SITE_LABEL,
  type DateBasis, type EntityRow, type ReviewFilters, type ReviewLogRow, type ReviewSite
} from '../lib/reviewAnalytics';
import { bucketLabel, bucketStart, GRANULARITY_LABEL, previousPeriod, type Granularity } from '../lib/periods';
import { addDays, todayIST } from '../lib/stayDate';
import { csvFileName, downloadCsv, istDateTime, type CsvColumn } from '../lib/csv';
import { formatTimestamp } from '../lib/format';
import type { ReviewSnapshot } from '../types/review';

type SiteFilter = ReviewSite | 'all';
type Preset = '7d' | '30d' | 'month' | 'year' | 'custom';
const SITE_COLOR: Record<ReviewSite, string> = { makemytrip: 'var(--chart-2)', goibibo: 'var(--chart-3)' };
const STAR_COLOR = ['var(--chart-1)', 'var(--chart-5)', 'var(--chart-4)', 'var(--chart-7)', 'var(--chart-3)'];
const PAGE_SIZE = 20;

const fmtRating = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2).replace(/0$/, ''));
const fmtPct = (v: number) => `${Math.round(v * 100)}%`;
const fmtInt = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('en-IN'));

function presetRange(p: Preset, today: string): { from: string; to: string } {
  if (p === '7d') return { from: addDays(today, -6), to: today };
  if (p === '30d') return { from: addDays(today, -29), to: today };
  if (p === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (p === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: addDays(today, -29), to: today };
}

/** Until Rating_History / Review_Log have rows, fall back to the latest snapshot so the page is useful immediately. */
function seedFromSnapshots(snaps: ReviewSnapshot[]) {
  const history = normalizeHistory(snaps.map((s) => ({
    captured_at: s.updated_at, property: s.property, city: s.city, site: s.site,
    rating: s.rating, ratings_count: s.ratings_count, reviews_count: s.reviews_count
  })));
  const months: Record<string, string> = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
  const stay = (when: string) => {
    let m = when.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4})$/);
    if (m && months[m[2].toLowerCase()]) return { d: `${m[3]}-${months[m[2].toLowerCase()]}-${m[1].padStart(2, '0')}`, p: 'day' };
    m = when.match(/^([A-Za-z]{3})[a-z]*\s+(\d{4})$/);
    if (m && months[m[1].toLowerCase()]) return { d: `${m[2]}-${months[m[1].toLowerCase()]}-01`, p: 'month' };
    return { d: '', p: '' };
  };
  const log = normalizeLog(snaps.flatMap((s) => s.reviews.map((r, i) => {
    const st = stay(r.when);
    return {
      review_id: `snap-${s.site}-${s.property}-${i}`, property: s.property, city: s.city, site: s.site, rating: r.rating,
      title: r.title, text: r.text, author: r.author, traveller: r.traveller, stay_label: r.when,
      stay_date: st.d, stay_precision: st.p, first_seen: s.updated_at, last_seen: s.updated_at
    };
  })));
  return { history, log };
}

function Stars({ value, size = 13 }: { value: number; size?: number }) {
  const full = Math.round(value);
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5 stars`}>
      {Array.from({ length: 5 }, (_, i) => (
        <Star key={i} aria-hidden="true" size={size} className={i < full ? 'fill-current' : ''} style={{ color: i < full ? 'var(--brand-gold)' : 'var(--border-strong)' }} />
      ))}
    </span>
  );
}

function Delta({ value, suffix = '', invert = false }: { value: number | null; suffix?: string; invert?: boolean }) {
  if (value == null || Math.abs(value) < 0.005) return <span className="text-xs text-ink-muted">no change</span>;
  const good = invert ? value < 0 : value > 0;
  const Icon = value > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="inline-flex items-center gap-0.5 text-xs font-semibold" style={{ color: good ? 'var(--brand-teal)' : 'var(--brand-coral)' }}>
      <Icon aria-hidden="true" size={12} /> {Math.abs(value) >= 10 ? Math.round(Math.abs(value)) : Math.abs(value).toFixed(2)}{suffix}
    </span>
  );
}

function Tile({ icon: Icon, label, value, sub, tint, color }: { icon: typeof Star; label: string; value: string; sub?: React.ReactNode; tint: string; color: string }) {
  return (
    <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm">
      <div className="flex items-start justify-between">
        <p className="kpi-tile-label">{label}</p>
        <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ background: tint, color }}><Icon aria-hidden="true" size={19} /></span>
      </div>
      <p className="mt-2 text-kpi font-extrabold tabular-nums text-ink-primary">{value}</p>
      <div className="mt-1 text-xs text-ink-muted">{sub}</div>
    </div>
  );
}

export const Ratings: React.FC = () => {
  const today = todayIST();
  const data = useReviewHistory();
  const snapshots = useReviews();
  const props = useProperties();

  const [preset, setPreset] = useState<Preset>('30d');
  const [range, setRange] = useState(() => presetRange('30d', today));
  const [granularity, setGranularity] = useState<Granularity>('week');
  const [site, setSite] = useState<SiteFilter>('all');
  const [city, setCity] = useState<string>('all');
  const [property, setProperty] = useState<string>('all');
  const [basis, setBasis] = useState<DateBasis>('stay');
  const [sortKey, setSortKey] = useState<keyof EntityRow>('avgRating');
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [query, setQuery] = useState('');
  const [starFilter, setStarFilter] = useState<number | 'all'>('all');
  const [page, setPage] = useState(1);
  const [exportMsg, setExportMsg] = useState('');

  // Data: real history when it exists, otherwise the latest snapshot as a starting point.
  const seeded = useMemo(() => seedFromSnapshots(snapshots.data), [snapshots.data]);
  const history = data.history.length ? data.history : seeded.history;
  const log = data.log.length ? data.log : seeded.log;
  const usingSnapshotOnly = !data.loading && !data.history.length;

  const catalog = useMemo(() => {
    const m = new Map<string, { property: string; city: string }>();
    for (const p of props.data) if (p.active !== false && p.name) m.set(p.name.toLowerCase(), { property: p.name, city: p.city });
    for (const h of history) if (!m.has(h.property.toLowerCase())) m.set(h.property.toLowerCase(), { property: h.property, city: h.city });
    return [...m.values()].filter((c) => history.some((h) => h.property.toLowerCase() === c.property.toLowerCase()) || log.some((l) => l.property.toLowerCase() === c.property.toLowerCase()));
  }, [props.data, history, log]);
  const cities = useMemo(() => [...new Set(catalog.map((c) => c.city).filter(Boolean))].sort(), [catalog]);
  const cityOf = (name: string) => catalog.find((c) => c.property.toLowerCase() === name.toLowerCase())?.city ?? '';

  const f: ReviewFilters = { from: range.from, to: range.to, site, city, property, basis };
  const prev = previousPeriod(range.from, range.to);
  const fPrev: ReviewFilters = { ...f, ...prev };

  const reviews = useMemo(() => filterReviews(log, f), [log, f.from, f.to, f.site, f.city, f.property, f.basis]); // eslint-disable-line react-hooks/exhaustive-deps
  const stars = starStats(reviews);
  const starsPrev = starStats(filterReviews(log, fPrev));
  const current = currentRatings(history, range.to, f);
  const currentPrev = currentRatings(history, prev.to, f);
  const newR = newRatings(history, range.from, range.to, f);
  const newRPrev = newRatings(history, prev.from, prev.to, f);
  const ratingOf = (s: ReviewSite, list = current) => list.find((c) => c.site === s)?.avgRating ?? null;

  const trend = useMemo(() => ratingTrend(history, f, granularity), [history, f.from, f.to, f.site, f.city, f.property, granularity]); // eslint-disable-line react-hooks/exhaustive-deps
  const volume = useMemo(() => {
    const map = new Map<string, Record<string, number | string>>();
    for (const r of reviews) {
      const d = reviewDay(r, basis);
      if (!d) continue;
      const b = bucketStart(d, granularity);
      const row = map.get(b) ?? { period: b, label: bucketLabel(b, granularity), s1: 0, s2: 0, s3: 0, s4: 0, s5: 0 };
      const k = `s${Math.min(5, Math.max(1, Math.round(r.rating)))}`;
      row[k] = (row[k] as number) + 1;
      map.set(b, row);
    }
    return [...map.values()].sort((a, b) => String(a.period).localeCompare(String(b.period)));
  }, [reviews, basis, granularity]);
  const distribution = ([5, 4, 3, 2, 1] as const).map((s) => ({ star: `${s}★`, count: stars.byStar[s] }));

  const rows = useMemo(() => {
    const list = entityRows('property', history, log, f, catalog);
    return [...list].sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      const an = typeof av === 'number' ? av : av == null ? -Infinity : String(av);
      const bn = typeof bv === 'number' ? bv : bv == null ? -Infinity : String(bv);
      return (an > bn ? 1 : an < bn ? -1 : 0) * sortDir;
    });
  }, [history, log, catalog, f.from, f.to, f.site, f.city, f.basis, sortKey, sortDir]); // eslint-disable-line react-hooks/exhaustive-deps
  const cityRows = useMemo(() => entityRows('city', history, log, { ...f, city: 'all' }, catalog), [history, log, catalog, f.from, f.to, f.site, f.basis]); // eslint-disable-line react-hooks/exhaustive-deps

  const feed = reviews
    .filter((r) => starFilter === 'all' || Math.round(r.rating) === starFilter)
    .filter((r) => !query.trim() || `${r.text} ${r.title} ${r.author} ${r.traveller}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (reviewDay(b, basis) ?? '').localeCompare(reviewDay(a, basis) ?? ''));
  const pages = Math.max(1, Math.ceil(feed.length / PAGE_SIZE));
  const pageRows = feed.slice((Math.min(page, pages) - 1) * PAGE_SIZE, Math.min(page, pages) * PAGE_SIZE);

  const scopeName = property !== 'all' ? property : city !== 'all' ? city : 'All properties';
  const rangePart = `${range.from}_to_${range.to}`;
  const sitePart = site === 'all' ? null : site;

  const sort = (k: keyof EntityRow) => { if (k === sortKey) setSortDir((d) => (d === 1 ? -1 : 1)); else { setSortKey(k); setSortDir(-1); } };
  // The page scrolls inside <main>, not the window, so bring that container back to the top too.
  const scrollToTop = () => { window.scrollTo?.({ top: 0 }); document.querySelector('main')?.scrollTo?.({ top: 0 }); };
  const openProperty = (name: string) => { setProperty(name); setCity(cityOf(name) || 'all'); setPage(1); scrollToTop(); };
  const flash = (n: number) => { setExportMsg(`Downloaded ${n} rows`); window.setTimeout(() => setExportMsg(''), 3000); };

  // ---------- CSV exports ----------
  type SummaryRow = ReturnType<typeof summarizeByPeriod>[number];
  const summaryCols: CsvColumn<SummaryRow>[] = [
    { header: 'Period start', value: (r) => r.periodStart },
    { header: 'Period', value: (r) => r.periodLabel },
    { header: 'Scope', value: (r) => r.scope },
    { header: 'City', value: (r) => r.city },
    { header: 'Site', value: (r) => (r.site === 'all' ? 'MakeMyTrip + Goibibo' : SITE_LABEL[r.site]) },
    { header: 'Average rating (end of period)', value: (r) => r.avgRating },
    { header: 'Total ratings (end of period)', value: (r) => r.totalRatings },
    { header: 'New ratings', value: (r) => r.newRatings },
    { header: 'New written reviews', value: (r) => r.newReviews },
    { header: 'Average stars of new reviews', value: (r) => r.avgStars },
    { header: 'Positive % (4-5 stars)', value: (r) => Math.round(r.positivePct * 1000) / 10 },
    { header: 'Negative % (1-2 stars)', value: (r) => Math.round(r.negativePct * 1000) / 10 }
  ];
  const exportSummary = (by: 'scope' | 'property' | 'city') => {
    let out: SummaryRow[] = [];
    if (by === 'scope') out = summarizeByPeriod(history, log, f, granularity, scopeName, city === 'all' ? '' : city);
    if (by === 'property') {
      for (const c of catalog.filter((x) => (city === 'all' || x.city === city) && (property === 'all' || x.property === property))) {
        out.push(...summarizeByPeriod(history, log, { ...f, property: c.property }, granularity, c.property, c.city));
      }
    }
    if (by === 'city') for (const c of cities.filter((x) => city === 'all' || x === city)) out.push(...summarizeByPeriod(history, log, { ...f, city: c, property: 'all' }, granularity, c, c));
    flash(downloadCsv(csvFileName(`ratings-summary-by-${by === 'scope' ? 'period' : by}`, scopeName, sitePart, GRANULARITY_LABEL[granularity], rangePart), summaryCols, out));
  };
  const exportReviews = () => {
    const cols: CsvColumn<ReviewLogRow>[] = [
      { header: 'Review day (' + (basis === 'stay' ? 'stay date' : 'first seen') + ')', value: (r) => reviewDay(r, basis) },
      { header: 'Property', value: (r) => r.property },
      { header: 'City', value: (r) => r.city },
      { header: 'Site', value: (r) => SITE_LABEL[r.site] },
      { header: 'Stars', value: (r) => r.rating },
      { header: 'Title', value: (r) => r.title },
      { header: 'Review', value: (r) => r.text },
      { header: 'Guest', value: (r) => r.author },
      { header: 'Traveller', value: (r) => r.traveller },
      { header: 'Stay (as shown)', value: (r) => r.stayLabel },
      { header: 'Stay date', value: (r) => r.stayDate },
      { header: 'Stay date precision', value: (r) => r.stayPrecision },
      { header: 'First seen (IST)', value: (r) => istDateTime(r.firstSeen) },
      { header: 'Last seen (IST)', value: (r) => istDateTime(r.lastSeen) },
      { header: 'Review id', value: (r) => r.id }
    ];
    flash(downloadCsv(csvFileName('reviews', scopeName, sitePart, rangePart), cols, feed));
  };
  const exportHistory = () => {
    const rowsH = history.filter((h) => h.day >= range.from && h.day <= range.to && (site === 'all' || h.site === site)
      && (city === 'all' || h.city === city) && (property === 'all' || h.property.toLowerCase() === property.toLowerCase()));
    flash(downloadCsv(csvFileName('rating-history', scopeName, sitePart, rangePart), [
      { header: 'Captured (IST)', value: (h) => istDateTime(h.capturedAt) },
      { header: 'Day', value: (h) => h.day },
      { header: 'Property', value: (h) => h.property },
      { header: 'City', value: (h) => h.city },
      { header: 'Site', value: (h) => SITE_LABEL[h.site] },
      { header: 'Rating', value: (h) => h.rating },
      { header: 'Total ratings', value: (h) => h.ratingsCount },
      { header: 'Total reviews', value: (h) => h.reviewsCount }
    ] as CsvColumn<typeof rowsH[number]>[], rowsH));
  };
  const exportTable = (level: 'property' | 'city') => {
    const list = level === 'property' ? rows : cityRows;
    flash(downloadCsv(csvFileName(`ratings-${level}-comparison`, scopeName, sitePart, rangePart), [
      { header: level === 'property' ? 'Property' : 'City', value: (r) => r.name },
      ...(level === 'property' ? [{ header: 'City', value: (r: EntityRow) => r.city }] : []),
      { header: 'MakeMyTrip rating', value: (r) => r.mmt?.rating ?? null },
      { header: 'MakeMyTrip total ratings', value: (r) => r.mmt?.ratings ?? null },
      { header: 'Goibibo rating', value: (r) => r.goibibo?.rating ?? null },
      { header: 'Goibibo total ratings', value: (r) => r.goibibo?.ratings ?? null },
      { header: 'Goibibo total reviews', value: (r) => r.goibibo?.reviews ?? null },
      { header: 'Average rating', value: (r) => r.avgRating },
      { header: 'Rating change vs previous period', value: (r) => r.ratingChange },
      { header: 'New ratings', value: (r) => r.newRatings },
      { header: 'New written reviews', value: (r) => r.newReviews },
      { header: 'Average stars of new reviews', value: (r) => r.avgStars },
      { header: 'Negative % (1-2 stars)', value: (r) => Math.round(r.negativePct * 1000) / 10 }
    ] as CsvColumn<EntityRow>[], list));
  };

  const [menuOpen, setMenuOpen] = useState(false);
  const exportsList: Array<[string, () => void]> = [
    [`${GRANULARITY_LABEL[granularity]} summary · ${scopeName}`, () => exportSummary('scope')],
    [`${GRANULARITY_LABEL[granularity]} summary · each property`, () => exportSummary('property')],
    [`${GRANULARITY_LABEL[granularity]} summary · each city`, () => exportSummary('city')],
    [`All reviews in view (${feed.length})`, exportReviews],
    ['Rating history (every run)', exportHistory],
    ['Property comparison table', () => exportTable('property')],
    ['City comparison table', () => exportTable('city')]
  ];

  const isProperty = property !== 'all';
  const snapFor = (s: ReviewSite) => snapshots.data.find((x) => x.site === s && x.property.toLowerCase() === property.toLowerCase());

  return (
    <div className="mx-auto max-w-content space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Breadcrumb + filters */}
      {/* relative z-20: the .rise animation gives this card its own stacking context, so without a z-index the
          Download CSV menu that opens from it is painted under the property hero below and cannot be clicked. */}
      <section className="rise relative z-20 rounded-lg border border-line bg-surface-1 shadow-sm" aria-label="Ratings filters">
        <div className="brand-bar rounded-b-none" aria-hidden="true" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Ratings scope" className="flex flex-wrap items-center gap-1.5 text-sm">
              <button type="button" className={`chip ${!isProperty && city === 'all' ? '' : ''}`} aria-pressed={!isProperty && city === 'all'} onClick={() => { setCity('all'); setProperty('all'); }}>
                <Building2 aria-hidden="true" size={14} /> All properties
              </button>
              {city !== 'all' && (<><ChevronRight aria-hidden="true" size={14} className="text-ink-muted" />
                <button type="button" className="chip" aria-pressed={!isProperty} onClick={() => setProperty('all')}><MapPin aria-hidden="true" size={14} /> {city}</button></>)}
              {isProperty && (<><ChevronRight aria-hidden="true" size={14} className="text-ink-muted" /><span className="chip" aria-pressed="true">{property}</span></>)}
            </nav>
            <div className="relative">
              <button type="button" className="btn btn-primary btn-sm" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
                <Download aria-hidden="true" size={15} /> Download CSV
              </button>
              {menuOpen && (
                <div role="menu" className="popover absolute right-0 z-30 mt-2 w-80 p-2">
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Uses the current filters · {range.from} → {range.to}</p>
                  {exportsList.map(([label, run]) => (
                    <button key={label} role="menuitem" type="button" className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-ink-primary hover:bg-[var(--bg-hover)]"
                      onClick={() => { run(); setMenuOpen(false); }}>
                      <Download aria-hidden="true" size={14} className="text-ink-muted" /> {label}
                    </button>
                  ))}
                </div>
              )}
              <span className="sr-only" aria-live="polite">{exportMsg}</span>
              {exportMsg && <p className="absolute right-0 mt-1 whitespace-nowrap text-xs font-semibold text-[var(--brand-teal)]">{exportMsg}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="field">
              <span className="label">City</span>
              <select className="select h-9 w-44 rounded-full" value={city} onChange={(e) => { setCity(e.target.value); setProperty('all'); }}>
                <option value="all">All cities</option>
                {cities.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="label">Property</span>
              <select className="select h-9 w-56 rounded-full" value={property} onChange={(e) => (e.target.value === 'all' ? setProperty('all') : openProperty(e.target.value))}>
                <option value="all">All properties</option>
                {catalog.filter((c) => city === 'all' || c.city === city).sort((a, b) => a.property.localeCompare(b.property)).map((c) => <option key={c.property} value={c.property}>{c.property}</option>)}
              </select>
            </label>
            <div className="field">
              <span className="label">Site</span>
              <div className="flex gap-1" role="group" aria-label="Site">
                {(['all', 'makemytrip', 'goibibo'] as SiteFilter[]).map((s) => (
                  <button key={s} type="button" className="chip" aria-pressed={site === s} onClick={() => setSite(s)}>
                    {s === 'all' ? 'Both' : <><span className="ota-dot" data-ota={s} />{SITE_LABEL[s]}</>}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <span className="label">Period</span>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Period">
                {([['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['year', 'This year'], ['custom', 'Custom']] as [Preset, string][]).map(([p, l]) => (
                  <button key={p} type="button" className="chip" aria-pressed={preset === p} onClick={() => { setPreset(p); if (p !== 'custom') setRange(presetRange(p, today)); }}>{l}</button>
                ))}
              </div>
            </div>
            {preset === 'custom' && (
              <div className="flex items-end gap-2">
                <label className="field"><span className="label">From</span><input type="date" className="input h-9 rounded-full" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} /></label>
                <label className="field"><span className="label">To</span><input type="date" className="input h-9 rounded-full" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} /></label>
              </div>
            )}
            <div className="field">
              <span className="label">Group by</span>
              <div className="flex gap-1" role="group" aria-label="Group by">
                {(['day', 'week', 'month', 'year'] as Granularity[]).map((g) => (
                  <button key={g} type="button" className="chip" aria-pressed={granularity === g} onClick={() => setGranularity(g)}>{GRANULARITY_LABEL[g]}</button>
                ))}
              </div>
            </div>
            <label className="field">
              <span className="label">Review date</span>
              <select className="select h-9 w-40 rounded-full" value={basis} onChange={(e) => setBasis(e.target.value as DateBasis)}>
                <option value="stay">Stay date</option>
                <option value="seen">First seen</option>
              </select>
            </label>
          </div>
          {usingSnapshotOnly && (
            <p className="rounded-xl border p-3 text-xs" style={{ background: 'var(--info-bg)', borderColor: 'var(--info-border)', color: 'var(--info-fg)' }}>
              Showing the latest snapshot only. Daily/weekly history and exact “new ratings” build up from each collection run once the updated Apps Script is deployed.
            </p>
          )}
          {data.error && !usingSnapshotOnly && <p className="text-xs" style={{ color: 'var(--danger-fg)' }}>{data.error}</p>}
        </div>
      </section>

      {/* Property header */}
      {isProperty && (
        <section className="hero rise p-6 sm:p-8" aria-labelledby="rating-property">
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-6">
            <div>
              <button type="button" className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-white/80 hover:text-white" onClick={() => setProperty('all')}>
                <ArrowLeft aria-hidden="true" size={14} /> Back to {city !== 'all' ? city : 'all properties'}
              </button>
              <h2 id="rating-property" className="text-2xl font-extrabold sm:text-3xl">{property}</h2>
              <p className="mt-1 text-sm text-white/70">{cityOf(property)}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(['makemytrip', 'goibibo'] as ReviewSite[]).map((s) => {
                const snap = snapFor(s);
                return (
                  <div key={s} className="min-w-[210px] rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm">
                    <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white/70"><span className="ota-dot" data-ota={s} />{SITE_LABEL[s]}</p>
                    <p className="mt-1 text-3xl font-extrabold">{snap?.rating != null ? `${snap.rating}` : '—'}<span className="text-base font-medium text-white/60">/5</span></p>
                    <p className="text-xs text-white/70">{[snap?.label, snap?.ratings_count != null && `${fmtInt(snap.ratings_count)} ratings`, snap?.reviews_count != null && `${fmtInt(snap.reviews_count)} reviews`].filter(Boolean).join(' · ') || 'Not listed'}</p>
                    {snap && <p className="mt-1 text-[11px] text-white/50">Updated {formatTimestamp(snap.updated_at)}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* KPI tiles */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-label="Rating summary">
        {(['makemytrip', 'goibibo'] as ReviewSite[]).filter((s) => site === 'all' || site === s).map((s) => {
          const now = ratingOf(s); const before = ratingOf(s, currentPrev);
          return <Tile key={s} icon={Star} label={`${SITE_LABEL[s]} rating`} value={fmtRating(now)} tint={s === 'makemytrip' ? 'var(--brand-lilac)' : 'var(--brand-mint)'} color={SITE_COLOR[s]}
            sub={<><Delta value={now != null && before != null ? now - before : null} /> · {current.find((c) => c.site === s)?.properties ?? 0} properties</>} />;
        })}
        <Tile icon={TrendingUp} label="Total ratings" value={fmtInt(current.reduce((a, c) => a + c.totalRatings, 0))} tint="var(--neutral-bg)" color="var(--text-secondary)" sub="Across sites, end of period" />
        <Tile icon={Star} label="New ratings" value={fmtInt(newR)} tint="var(--brand-blush)" color="var(--brand-coral)" sub={<><Delta value={newR - newRPrev} /> vs previous period</>} />
        <Tile icon={MessageSquareText} label="New written reviews" value={fmtInt(stars.count)} tint="var(--brand-lilac)" color="var(--brand-purple)"
          sub={<>avg {stars.avg != null ? stars.avg.toFixed(1) : '—'}★ · <Delta value={stars.count - starsPrev.count} /></>} />
        <Tile icon={stars.negative > 0.3 ? ThumbsDown : ThumbsUp} label="Positive / negative" value={stars.count ? `${fmtPct(stars.positive)} / ${fmtPct(stars.negative)}` : '—'} tint="var(--brand-mint)" color="var(--brand-teal)"
          sub={<>negative <Delta value={stars.count && starsPrev.count ? (stars.negative - starsPrev.negative) * 100 : null} suffix="pt" invert /></>} />
      </section>

      {/* Charts */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm xl:col-span-2">
          <h3 className="text-md font-bold text-ink-primary panel-title">Rating trend</h3>
          <p className="mb-3 text-xs text-ink-muted">{GRANULARITY_LABEL[granularity]} · average rating at the end of each period</p>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend} margin={{ left: 0, right: 16, top: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis domain={[1, 5]} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} width={32} />
                <Tooltip contentStyle={{ borderRadius: 12, border: '1px solid var(--border-default)', background: 'var(--bg-surface-2)', color: 'var(--text-primary)' }} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                {(['makemytrip', 'goibibo'] as ReviewSite[]).filter((s) => site === 'all' || site === s).map((s) => (
                  <Line key={s} type="monotone" dataKey={s} name={SITE_LABEL[s]} stroke={SITE_COLOR[s]} strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm">
          <h3 className="text-md font-bold text-ink-primary panel-title">Star distribution</h3>
          <p className="mb-3 text-xs text-ink-muted">{stars.count} written reviews in the period</p>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={distribution} layout="vertical" margin={{ left: 0, right: 16 }}>
                <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
                <XAxis type="number" allowDecimals={false} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="star" width={36} stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'var(--bg-hover)' }} contentStyle={{ borderRadius: 12, border: '1px solid var(--border-default)', background: 'var(--bg-surface-2)', color: 'var(--text-primary)' }} />
                <Bar dataKey="count" name="Reviews" fill="var(--brand-gold)" radius={[0, 6, 6, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm xl:col-span-3">
          <h3 className="text-md font-bold text-ink-primary panel-title">New written reviews</h3>
          <p className="mb-3 text-xs text-ink-muted">{GRANULARITY_LABEL[granularity]} · by {basis === 'stay' ? 'stay date' : 'first seen date'} · stacked by stars</p>
          {volume.length === 0 ? <p className="state">No written reviews in this period.</p> : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={volume} margin={{ left: 0, right: 16 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="label" stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} width={32} />
                  <Tooltip cursor={{ fill: 'var(--bg-hover)' }} contentStyle={{ borderRadius: 12, border: '1px solid var(--border-default)', background: 'var(--bg-surface-2)', color: 'var(--text-primary)' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  {[1, 2, 3, 4, 5].map((s) => <Bar key={s} dataKey={`s${s}`} name={`${s}★`} stackId="stars" fill={STAR_COLOR[s - 1]} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* Comparison tables (all / city level) */}
      {!isProperty && city === 'all' && (
        <section className="rounded-lg border border-line bg-surface-1 p-5 shadow-sm" aria-labelledby="city-table">
          <h3 id="city-table" className="text-md font-bold text-ink-primary panel-title">Cities</h3>
          <p className="mb-3 text-xs text-ink-muted">Click a city to focus on it</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            {cityRows.map((c) => (
              <button key={c.name} type="button" onClick={() => setCity(c.name)} className="lift rounded-xl border border-line bg-[var(--bg-hover)] p-4 text-left">
                <p className="flex items-center gap-1.5 text-sm font-bold text-ink-primary"><MapPin aria-hidden="true" size={14} />{c.name}</p>
                <p className="mt-2 text-2xl font-extrabold text-ink-primary">{fmtRating(c.avgRating)}<span className="text-sm font-medium text-ink-muted">/5</span></p>
                <p className="text-xs text-ink-muted">{fmtInt((c.mmt?.ratings ?? 0) + (c.goibibo?.ratings ?? 0))} ratings · {c.newReviews} new reviews</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {!isProperty && (
        <section className="rounded-lg border border-line bg-surface-1 shadow-sm" aria-labelledby="prop-table">
          <div className="flex flex-wrap items-end justify-between gap-2 p-5 pb-3">
            <div>
              <h3 id="prop-table" className="text-md font-bold text-ink-primary panel-title">{city === 'all' ? 'All properties' : `Properties in ${city}`}</h3>
              <p className="text-xs text-ink-muted">Click a property for its full stats · click a column to sort</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="table min-w-[900px]">
              <thead>
                <tr>
                  {([['name', 'Property'], ['city', 'City'], ['mmt', 'MakeMyTrip'], ['goibibo', 'Goibibo'], ['avgRating', 'Avg rating'], ['ratingChange', 'Change'], ['newRatings', 'New ratings'], ['newReviews', 'New reviews'], ['avgStars', 'Avg ★ new'], ['negativePct', 'Negative']] as [keyof EntityRow, string][]).map(([k, l]) => (
                    <th key={k} aria-sort={sortKey === k ? (sortDir === 1 ? 'ascending' : 'descending') : 'none'} onClick={() => sort(k)} className={k === 'name' || k === 'city' ? '' : 'num'}>{l}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.name} className="cursor-pointer" onClick={() => openProperty(r.name)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openProperty(r.name)}>
                    <td className="font-semibold">{r.name}</td>
                    <td>{r.city}</td>
                    <td className="num">{r.mmt ? `${fmtRating(r.mmt.rating)} · ${fmtInt(r.mmt.ratings)}` : '—'}</td>
                    <td className="num">{r.goibibo ? `${fmtRating(r.goibibo.rating)} · ${fmtInt(r.goibibo.ratings)}` : '—'}</td>
                    <td className="num font-bold">{fmtRating(r.avgRating)}</td>
                    <td className="num"><Delta value={r.ratingChange} /></td>
                    <td className="num">{fmtInt(r.newRatings)}</td>
                    <td className="num">{r.newReviews}</td>
                    <td className="num">{r.avgStars != null ? r.avgStars.toFixed(1) : '—'}</td>
                    <td className="num">{r.newReviews ? fmtPct(r.negativePct) : '—'}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={10} className="state">No rating data yet for this selection.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Property view: traveller mix */}
      {isProperty && (
        <section className="rounded-lg border border-line bg-surface-1 p-5 shadow-sm" aria-labelledby="mix">
          <h3 id="mix" className="text-md font-bold text-ink-primary panel-title">Who is reviewing</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {travellerMix(reviews).map((t) => <span key={t.traveller} className="chip">{t.traveller} · {t.count}</span>)}
            {reviews.length === 0 && <span className="text-xs text-ink-muted">No written reviews in this period.</span>}
          </div>
        </section>
      )}

      {/* Review feed */}
      <section className="rounded-lg border border-line bg-surface-1 p-5 shadow-sm" aria-labelledby="feed">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="feed" className="text-md font-bold text-ink-primary panel-title">Reviews</h3>
            <p className="text-xs text-ink-muted">{feed.length} reviews · {scopeName} · newest first</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search reviews</span>
              <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input className="input h-9 w-56 rounded-full pl-9" placeholder="Search text or guest" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
            </label>
            {(['all', 5, 4, 3, 2, 1] as const).map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={starFilter === s} onClick={() => { setStarFilter(s); setPage(1); }}>{s === 'all' ? 'All' : `${s}★`}</button>
            ))}
          </div>
        </div>
        <ul className="mt-4 space-y-2">
          {pageRows.map((r) => (
            <li key={r.id} className="rounded-xl bg-[var(--bg-hover)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <Stars value={r.rating} />
                  {r.title && <span className="text-xs font-bold text-ink-primary">{r.title}</span>}
                  <span className="flex items-center gap-1 text-[11px] text-ink-muted"><span className="ota-dot" data-ota={r.site} />{SITE_LABEL[r.site]}{!isProperty && ` · ${r.property}`}</span>
                </span>
                <span className="text-[11px] text-ink-muted">{[r.author, r.traveller, r.stayLabel].filter(Boolean).join(' · ')}</span>
              </div>
              <p className="mt-1 text-sm leading-6 text-ink-secondary">{r.text || <em className="text-ink-muted">Rating only, no comment.</em>}</p>
            </li>
          ))}
          {pageRows.length === 0 && <li className="state">No reviews match.</li>}
        </ul>
        {pages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2">
            <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
            <span className="text-xs text-ink-muted">Page {Math.min(page, pages)} of {pages}</span>
            <button type="button" className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        )}
      </section>
    </div>
  );
};
