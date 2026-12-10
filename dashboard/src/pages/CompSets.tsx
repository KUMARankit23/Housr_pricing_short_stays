import { useMemo, useState } from 'react';
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { AlertTriangle, ArrowLeft, Download, ExternalLink, Gauge, Scale, Star, Target, Trophy, Users } from 'lucide-react';
import { useCompSets } from '../hooks/useCompSets';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useReviews } from '../hooks/useReviews';
import { useStayDate } from '../hooks/stayDateContext';
import {
  COMP_SITE_LABEL, compAlerts, compSnapshot, compTrend, latestCompRatings, missingLinks, nightsBetween, noIndexReason, rankShare,
  type CompSite, type CompSnapshot, type EntryStatus, type NoIndexReason, type PriceBasis, type SuggestedAction
} from '../lib/compAnalytics';
import { addDays, formatDay } from '../lib/stayDate';
import { csvFileName, downloadCsv, type CsvColumn } from '../lib/csv';
import { formatTimestamp } from '../lib/format';
import { ManageCompSets } from '../components/compsets/ManageCompSets';
import { PropertyPhoto } from '../components/brand/PropertyPhoto';

type View = 'overview' | 'manage';
const inr = (v: number | null | undefined) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
/** Signed rupees: +₹120 / −₹80. */
const sinr = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`);
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v * 100))}%`);
const idx = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2));
const STATUS_TEXT: Record<EntryStatus, string> = { available: 'Available', sold_out: 'Sold out', no_data: 'No price yet', no_link: 'No link' };
const STATUS_TONE: Record<EntryStatus, string> = { available: 'success', sold_out: 'danger', no_data: 'neutral', no_link: 'warning' };
const ACTION_TONE: Record<SuggestedAction['code'], string> = {
  raise_10: 'success', raise_5: 'success', cut_5: 'warning', below_floor: 'danger', above_ceiling: 'danger', hold: 'info', no_data: 'neutral'
};

/** Card badge when there is no index: the reason, in words. */
const NO_INDEX: Record<NoIndexReason, { tone: string; text: string; detail: string }> = {
  not_in_master: { tone: 'warning', text: 'Not in property list', detail: 'This comp set points to a Housr property that is not in Property_Master, so no Housr price is collected. Add the property or fix the comp-set rule.' },
  all_sold_out: { tone: 'neutral', text: 'Everyone sold out', detail: 'Housr and every competitor are sold out for this night.' },
  housr_sold_out: { tone: 'neutral', text: 'Housr sold out', detail: 'Housr has no rooms left for this night on this OTA, so there is no price to compare.' },
  housr_not_read: { tone: 'neutral', text: 'Housr not read yet', detail: 'No Housr price has been captured for this night on this OTA yet.' },
  comps_sold_out: { tone: 'success', text: 'All competitors sold out', detail: 'Every competitor is sold out while Housr still has rooms: room to raise.' },
  no_comp_prices: { tone: 'neutral', text: 'No competitor prices yet', detail: 'No competitor price has been captured for this night on this OTA yet.' }
};

/** Card badge: Housr's position against the market, or why there is none. */
function cardBadge(s: CompSnapshot, tracked: string[] | null): { tone: string; text: string; detail?: string } {
  const reason = noIndexReason(s, tracked);
  return reason ? NO_INDEX[reason] : positionTone(s.index, s.rule.targetIndex);
}

/** Where Housr sits against the comp median, as a colour. */
function positionTone(index: number | null, target: number | null): { tone: string; text: string } {
  if (index == null) return { tone: 'neutral', text: 'No comparison yet' };
  const t = target ?? 0.85;
  if (index > t + 0.1) return { tone: 'danger', text: 'Above target' };
  if (index < t - 0.1) return { tone: 'success', text: 'Below target: room to raise' };
  return { tone: 'info', text: 'On target' };
}

function Tile({ icon: Icon, label, value, sub }: { icon: typeof Star; label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface-1 p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="kpi-tile-label">{label}</p>
        <Icon aria-hidden="true" size={18} className="text-ink-muted" />
      </div>
      <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink-primary">{value}</p>
      {sub && <div className="mt-1 text-xs text-ink-muted">{sub}</div>}
    </div>
  );
}

function PropertyCard({ s, tracked, onOpen }: { s: CompSnapshot; tracked: string[] | null; onOpen: () => void }) {
  const pos = cardBadge(s, tracked);
  return (
    <button type="button" onClick={onOpen} className="card card-interactive w-full overflow-hidden text-left" aria-label={`Open comp set for ${s.rule.housrProperty}`}>
      <PropertyPhoto name={s.rule.housrProperty} className="card-cover" />
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-base font-bold text-ink-primary">{s.rule.housrProperty}</p>
          <p className="text-xs text-ink-muted">{s.rule.compSetId} · {s.entries.length} competitors</p>
        </div>
        <span className="badge" data-tone={pos.tone} title={pos.detail}>{pos.text}</span>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-xs text-ink-muted">Index</dt><dd className="text-lg font-extrabold tabular-nums">{idx(s.index)}</dd></div>
        <div><dt className="text-xs text-ink-muted">Housr</dt><dd className="font-bold tabular-nums">{s.housr.status === 'sold_out' ? 'Sold out' : inr(s.housr.price)}</dd></div>
        <div><dt className="text-xs text-ink-muted">Comp median</dt><dd className="font-bold tabular-nums">{inr(s.median)}</dd></div>
        <div><dt className="text-xs text-ink-muted">Rank</dt><dd className="tabular-nums">{s.rank != null ? `${s.rank} of ${s.rankOf}` : '—'}</dd></div>
        <div><dt className="text-xs text-ink-muted">Sold out</dt><dd className="tabular-nums">{s.soldOut} of {s.entries.length}</dd></div>
        <div><dt className="text-xs text-ink-muted">Rating gap</dt><dd className="tabular-nums">{s.ratingGap == null ? '—' : `${s.ratingGap > 0 ? '+' : ''}${s.ratingGap.toFixed(1)}★`}</dd></div>
      </dl>
      <p className="mt-3"><span className="badge" data-tone={ACTION_TONE[s.action.code]}>{s.action.label}</span></p>
    </button>
  );
}

export const CompSets: React.FC = () => {
  const comp = useCompSets();
  const housr = usePricingRecords();
  const reviews = useReviews();
  const props = useProperties();
  const stay = useStayDate();

  const [view, setView] = useState<View>('overview');
  const [site, setSite] = useState<CompSite>('makemytrip');
  const [basis, setBasis] = useState<PriceBasis>('pretax');
  const [city, setCity] = useState('all');
  const [night, setNight] = useState(stay.night);
  const [open, setOpen] = useState<string | null>(null);
  const [trendDays, setTrendDays] = useState(14);
  const [msg, setMsg] = useState('');

  const trackedProperties = useMemo(() => props.data.map((p) => p.name), [props.data]);
  // Only claim "not in property list" once the list has actually loaded.
  const trackedForBadges = !props.loading && !props.error && trackedProperties.length ? trackedProperties : null;
  const ratingIndex = useMemo(() => latestCompRatings(comp.prices), [comp.prices]);
  const cityOfSet = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of comp.competitors) if (c.city && !m.has(c.compSetId)) m.set(c.compSetId, c.city);
    return m;
  }, [comp.competitors]);
  const cities = useMemo(() => [...new Set(cityOfSet.values())].sort(), [cityOfSet]);

  const base = useMemo(() => ({
    competitors: comp.competitors, compPrices: comp.prices, housrRecords: housr.data, housrRatings: reviews.data,
    site, basis, ratingIndex
  }), [comp.competitors, comp.prices, housr.data, reviews.data, site, basis, ratingIndex]);

  const snapshots = useMemo(() => comp.rules
    .filter((r) => city === 'all' || cityOfSet.get(r.compSetId) === city)
    .map((rule) => compSnapshot({ ...base, rule, night })), [comp.rules, base, night, city, cityOfSet]);
  const alerts = useMemo(() => compAlerts(snapshots, comp.prices, basis), [snapshots, comp.prices, basis]);
  const compared = snapshots.filter((s) => s.index != null);
  const avgIndex = compared.length ? compared.reduce((a, s) => a + (s.index as number), 0) / compared.length : null;
  const compression = snapshots.filter((s) => s.soldOut >= 2).length;
  const needLinks = missingLinks(comp.competitors).length;
  const lastCapture = comp.prices.length ? comp.prices[comp.prices.length - 1].capturedAt : null;

  const selected = open ? snapshots.find((s) => s.rule.housrProperty === open) ?? null : null;
  const trend = useMemo(() => (selected
    ? compTrend({ ...base, rule: selected.rule }, nightsBetween(addDays(night, -(trendDays - 1)), night))
    : []), [selected, base, night, trendDays]);
  const share = rankShare(trend);

  const exportOverview = () => {
    const cols: CsvColumn<CompSnapshot>[] = [
      { header: 'Stay night', value: (s) => s.night }, { header: 'OTA', value: (s) => COMP_SITE_LABEL[s.site] },
      { header: 'Price basis', value: () => (basis === 'pretax' ? 'Before tax' : 'Final incl. tax') },
      { header: 'Housr property', value: (s) => s.rule.housrProperty }, { header: 'Comp set', value: (s) => s.rule.compSetId },
      { header: 'Housr price', value: (s) => s.housr.price }, { header: 'Housr status', value: (s) => s.housr.status },
      { header: 'Comp median', value: (s) => s.median }, { header: 'Comp min', value: (s) => s.min }, { header: 'Comp max', value: (s) => s.max },
      { header: 'Index', value: (s) => (s.index == null ? null : Math.round(s.index * 1000) / 1000) },
      { header: 'Target index', value: (s) => s.rule.targetIndex }, { header: 'Rank', value: (s) => s.rank }, { header: 'Of', value: (s) => s.rankOf },
      { header: 'Competitors sold out', value: (s) => s.soldOut }, { header: 'Competitors with price', value: (s) => s.available },
      { header: 'Housr rating', value: (s) => s.housr.rating }, { header: 'Comp median rating', value: (s) => s.medianRating },
      { header: 'Suggested action', value: (s) => s.action.label }, { header: 'Suggested price', value: (s) => s.action.suggestedPrice }
    ];
    const n = downloadCsv(csvFileName('comp-sets', night, site, basis), cols, snapshots);
    setMsg(`Downloaded ${n} rows`);
  };
  const exportDetail = (s: CompSnapshot) => {
    type Row = { name: string; role: string; status: string; price: number | null; final: number | null; gap: number | null; rating: number | null; ratings: number | null; captured: string | null; minutes: number | null };
    const rows: Row[] = [
      { name: `${s.rule.housrProperty} (Housr)`, role: 'Housr', status: s.housr.status, price: s.housr.price, final: s.housr.final, gap: null, rating: s.housr.rating, ratings: s.housr.ratingsCount, captured: s.housr.capturedAt, minutes: 0 },
      ...s.entries.map((e) => ({ name: e.competitor, role: e.role, status: e.status, price: e.price, final: e.final, gap: e.gap, rating: e.rating, ratings: e.ratingsCount, captured: e.capturedAt, minutes: e.minutesFromHousr }))
    ];
    const n = downloadCsv(csvFileName('comp-set', s.rule.housrProperty, night, site), [
      { header: 'Property', value: (r) => r.name }, { header: 'Role', value: (r) => r.role }, { header: 'Status', value: (r) => r.status },
      { header: basis === 'pretax' ? 'Price before tax' : 'Final price', value: (r) => r.price }, { header: 'Final incl. tax', value: (r) => r.final },
      { header: 'Housr minus this', value: (r) => r.gap }, { header: 'Rating', value: (r) => r.rating }, { header: 'Ratings count', value: (r) => r.ratings },
      { header: 'Captured at', value: (r) => r.captured }, { header: 'Minutes from Housr capture', value: (r) => r.minutes }
    ] as CsvColumn<Row>[], rows);
    setMsg(`Downloaded ${n} rows`);
  };

  const loading = comp.loading && !comp.rules.length;

  return (
    <div className="mx-auto max-w-content space-y-6 p-4 sm:p-6 lg:p-8">
      <section className="relative z-10 rounded-lg border border-line bg-surface-1 shadow-sm" aria-label="Comp set filters">
        <div className="brand-bar rounded-b-none" aria-hidden="true" />
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1" role="tablist" aria-label="Comp set views">
              <button type="button" role="tab" className="chip" aria-selected={view === 'overview'} aria-pressed={view === 'overview'} onClick={() => setView('overview')}>Analysis</button>
              <button type="button" role="tab" className="chip" aria-selected={view === 'manage'} aria-pressed={view === 'manage'} onClick={() => { setView('manage'); setOpen(null); }}>Manage comp sets</button>
            </div>
            <p className="text-xs text-ink-muted">Last competitor capture: {lastCapture ? formatTimestamp(lastCapture) : 'none yet'}</p>
          </div>
          {view === 'overview' && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="field">
                <span className="label">Stay night</span>
                <div className="flex items-center gap-1">
                  <button type="button" className="btn btn-secondary btn-sm h-9" aria-label="Previous night" onClick={() => setNight(addDays(night, -1))}>‹</button>
                  <input type="date" className="input h-9 rounded-full" value={night} onChange={(e) => e.target.value && setNight(e.target.value)} aria-label="Stay night" />
                  <button type="button" className="btn btn-secondary btn-sm h-9" aria-label="Next night" onClick={() => setNight(addDays(night, 1))}>›</button>
                  <button type="button" className="chip" aria-pressed={night === stay.today} onClick={() => setNight(stay.today)}>Tonight</button>
                </div>
              </div>
              <div className="field">
                <span className="label">OTA</span>
                <div className="flex gap-1" role="group" aria-label="OTA">
                  {(['makemytrip', 'goibibo'] as CompSite[]).map((s) => (
                    <button key={s} type="button" className="chip" aria-pressed={site === s} onClick={() => setSite(s)}><span className="ota-dot" data-ota={s} />{COMP_SITE_LABEL[s]}</button>
                  ))}
                </div>
              </div>
              <div className="field">
                <span className="label">Price</span>
                <div className="flex gap-1" role="group" aria-label="Price basis">
                  <button type="button" className="chip" aria-pressed={basis === 'pretax'} onClick={() => setBasis('pretax')}>Before tax</button>
                  <button type="button" className="chip" aria-pressed={basis === 'final'} onClick={() => setBasis('final')}>Final incl. tax</button>
                </div>
              </div>
              <label className="field">
                <span className="label">City</span>
                <select className="select h-9 w-40 rounded-full" value={city} onChange={(e) => setCity(e.target.value)}>
                  <option value="all">All cities</option>
                  {cities.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <div className="ml-auto flex items-center gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => (selected ? exportDetail(selected) : exportOverview())}><Download aria-hidden="true" size={15} /> Download CSV</button>
                <span className="text-xs font-semibold text-[var(--brand-teal)]" role="status" aria-live="polite">{msg}</span>
              </div>
            </div>
          )}
          {comp.error && <p className="text-xs" style={{ color: 'var(--danger-fg)' }}>{comp.error}</p>}
          {basis === 'pretax' && view === 'overview' && <p className="text-xs text-ink-muted">Before tax = price after visible discounts, before taxes (how the rate rules' floor and ceiling are set). Same night, same OTA; sold-out competitors are left out of the median and rank.</p>}
        </div>
      </section>

      {loading && <p className="text-sm text-ink-muted" role="status">Loading comp sets…</p>}
      {!loading && !comp.rules.length && !comp.error && (
        <section className="card text-sm text-ink-secondary">
          No comp sets yet. Import the comp-set tracker (see docs/COMP_SETS.md) or add competitors under <b>Manage comp sets</b>.
        </section>
      )}

      {view === 'manage' && (
        <button type="button" className="back-btn" onClick={() => setView('overview')}>
          <ArrowLeft aria-hidden="true" size={16} /> Back to analysis
        </button>
      )}
      {view === 'manage' && (
        <ManageCompSets competitors={comp.competitors} rules={comp.rules} trackedProperties={trackedProperties} onChanged={comp.reload} />
      )}

      {view === 'overview' && !selected && comp.rules.length > 0 && (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-label="Comp set summary">
            <Tile icon={Users} label="Properties compared" value={`${compared.length} of ${snapshots.length}`} sub={`${formatDay(night)} · ${COMP_SITE_LABEL[site]}`} />
            <Tile icon={Gauge} label="Average price index" value={idx(avgIndex)} sub="Housr ÷ competitor median (1.00 = market)" />
            <Tile icon={Target} label="On / above / below target" value={`${snapshots.filter((s) => positionTone(s.index, s.rule.targetIndex).tone === 'info').length} / ${snapshots.filter((s) => positionTone(s.index, s.rule.targetIndex).tone === 'danger').length} / ${snapshots.filter((s) => positionTone(s.index, s.rule.targetIndex).tone === 'success').length}`} sub="Target index ±0.10 per rate rules" />
            <Tile icon={Trophy} label="High demand" value={String(compression)} sub="Properties with 2+ competitors sold out" />
            <Tile icon={AlertTriangle} label="Competitors needing links" value={String(needLinks)} sub={needLinks ? <button type="button" className="font-semibold text-[var(--brand-teal)] hover:underline" onClick={() => setView('manage')}>Add links</button> : 'All competitors can be collected'} />
          </section>

          {alerts.length > 0 && (
            <section className="card" aria-labelledby="comp-alerts">
              <h2 id="comp-alerts" className="mb-2 text-base font-bold text-ink-primary panel-title">Alerts · {formatDay(night)}</h2>
              <ul className="space-y-1.5">
                {alerts.slice(0, 12).map((a, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <span className="badge" data-tone={a.level === 'high' ? 'danger' : a.level === 'medium' ? 'warning' : 'info'}>{a.level}</span>
                    <span><b>{a.property}</b>: {a.message}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Housr properties">
            {snapshots.slice().sort((a, b) => (b.index ?? -1) - (a.index ?? -1)).map((s) => (
              <PropertyCard key={s.rule.housrProperty} s={s} tracked={trackedForBadges} onOpen={() => setOpen(s.rule.housrProperty)} />
            ))}
          </section>
        </>
      )}

      {view === 'overview' && selected && (
        <>
          <section className="hero p-6 sm:p-8" aria-labelledby="comp-property">
            <div className="relative z-10 flex flex-wrap items-start justify-between gap-6">
              <div>
                <button type="button" className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-white/80 hover:text-white" onClick={() => setOpen(null)}>
                  <ArrowLeft aria-hidden="true" size={14} /> All comp sets
                </button>
                <h2 id="comp-property" className="text-2xl font-extrabold sm:text-3xl">{selected.rule.housrProperty}</h2>
                <p className="mt-1 text-sm text-white/70">{selected.rule.compSetId} · {cityOfSet.get(selected.rule.compSetId)} · {formatDay(night)} · {COMP_SITE_LABEL[site]}</p>
                {!trackedProperties.some((p) => p.toLowerCase() === selected.rule.housrProperty.toLowerCase()) && (
                  <p className="mt-2 text-xs text-white/80">This property is not in Property Management yet, so Housr's own price is not collected.</p>
                )}
              </div>
              <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70">Suggested action</p>
                <p className="mt-1 text-xl font-extrabold">{selected.action.label}</p>
                <p className="text-xs text-white/80">{selected.action.detail}</p>
                {selected.action.suggestedPrice != null && <p className="mt-1 text-sm">Suggested: <b>{inr(selected.action.suggestedPrice)}</b> {basis === 'pretax' ? 'before tax' : 'incl. tax'}</p>}
                <p className="mt-1 text-[11px] text-white/60">Floor {inr(selected.rule.floor)} · ceiling {inr(selected.rule.ceiling)} · target {idx(selected.rule.targetIndex)}. Check pickup before cutting.</p>
              </div>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6" aria-label="Comparison summary">
            <Tile icon={Gauge} label="Price index" value={idx(selected.index)} sub={`Target ${idx(selected.rule.targetIndex)}`} />
            <Tile icon={Scale} label="Housr vs median" value={sinr(selected.gapToMedian)} sub={pct(selected.gapToMedianPct)} />
            <Tile icon={Trophy} label="Rank (1 = cheapest)" value={selected.rank != null ? `${selected.rank} of ${selected.rankOf}` : '—'} sub={`Cheapest ${inr(selected.min)} · dearest ${inr(selected.max)}`} />
            <Tile icon={Users} label="Competitors sold out" value={`${selected.soldOut} of ${selected.entries.length}`} sub={selected.missing ? `${selected.missing} without a price yet` : 'All competitors read'} />
            <Tile icon={Star} label="Rating: Housr vs median" value={`${selected.housr.rating ?? '—'} vs ${selected.medianRating ?? '—'}`} sub={selected.ratingGap == null ? 'No rating yet' : `${selected.ratingGap > 0 ? '+' : ''}${selected.ratingGap.toFixed(2)}★ · ${selected.higherRated} rated higher`} />
            <Tile icon={Target} label={`Last ${share.nights} compared nights`} value={`${share.cheapest} / ${share.middle} / ${share.dearest}`} sub="Cheapest / middle / dearest" />
          </section>

          <section className="card" aria-labelledby="comp-table">
            <h2 id="comp-table" className="mb-3 text-base font-bold text-ink-primary panel-title">Housr and its competitors · {formatDay(night)} · {COMP_SITE_LABEL[site]}</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Property</th><th scope="col">Role</th><th scope="col">Status</th>
                    <th scope="col" className="text-right">{basis === 'pretax' ? 'Before tax' : 'Final'}</th>
                    <th scope="col" className="text-right">Housr − this</th>
                    <th scope="col">Rating</th><th scope="col">Captured</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ background: 'var(--bg-selected)' }}>
                    <th scope="row" className="font-bold text-ink-primary">{selected.rule.housrProperty} <span className="badge" data-tone="info">Housr</span></th>
                    <td>—</td>
                    <td><span className="badge" data-tone={STATUS_TONE[selected.housr.status]}>{STATUS_TEXT[selected.housr.status]}</span></td>
                    <td className="text-right font-bold tabular-nums">{inr(selected.housr.price)}</td>
                    <td className="text-right">—</td>
                    <td className="tabular-nums">{selected.housr.rating != null ? `${selected.housr.rating}★` : '—'}{selected.housr.ratingsCount != null && <span className="text-ink-muted"> ({selected.housr.ratingsCount})</span>}</td>
                    <td className="text-xs text-ink-muted">{selected.housr.capturedAt ? formatTimestamp(selected.housr.capturedAt) : '—'}</td>
                  </tr>
                  {selected.entries.slice().sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity)).map((e) => {
                    const c = comp.competitors.find((x) => x.compId === e.compId);
                    const url = site === 'makemytrip' ? c?.makemytripUrl : c?.goibiboUrl;
                    return (
                      <tr key={e.compId}>
                        <th scope="row" className="font-semibold text-ink-primary">
                          {url ? <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">{e.competitor}<ExternalLink aria-hidden="true" size={11} /></a> : e.competitor}
                          <div className="text-xs font-normal text-ink-muted">{[e.locality, e.product].filter(Boolean).join(' · ')}</div>
                        </th>
                        <td><span className="badge" data-tone="neutral">{e.role}</span></td>
                        <td><span className="badge" data-tone={STATUS_TONE[e.status]}>{STATUS_TEXT[e.status]}</span></td>
                        <td className="text-right tabular-nums">{inr(e.price)}</td>
                        <td className="text-right tabular-nums" style={{ color: e.gap == null ? undefined : e.gap > 0 ? 'var(--danger-fg)' : 'var(--success-fg)' }}>
                          {e.gap == null ? '—' : `${sinr(e.gap)} (${pct(e.gapPct)})`}
                        </td>
                        <td className="tabular-nums">{e.rating != null ? `${e.rating}★` : '—'}{e.ratingsCount != null && <span className="text-ink-muted"> ({e.ratingsCount})</span>}
                          {e.ratingSource === 'tracker' && <span className="ml-1 text-[10px] text-ink-muted" title="From the Dec 2026 tracker; replaced by live ratings after the first capture">tracker</span>}</td>
                        <td className="text-xs text-ink-muted">{e.capturedAt ? `${formatTimestamp(e.capturedAt)}${e.minutesFromHousr != null ? ` · ${e.minutesFromHousr} min from Housr` : ''}` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="card">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink-primary panel-title">Price over time</h2>
                <div className="flex gap-1" role="group" aria-label="Nights shown">
                  {[7, 14, 30, 60].map((d) => <button key={d} type="button" className="chip" aria-pressed={trendDays === d} onClick={() => setTrendDays(d)}>{d} nights</button>)}
                </div>
              </div>
              <div className="h-72" role="img" aria-label="Housr price against competitor median and range">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={trend.map((p) => ({ ...p, range: p.min != null && p.max != null ? [p.min, p.max] : null }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="night" tickFormatter={(d: string) => d.slice(5)} fontSize={11} />
                    <YAxis fontSize={11} tickFormatter={(v: number) => `₹${v}`} width={60} />
                    <Tooltip formatter={(v: unknown) => (Array.isArray(v) ? `${inr(v[0])} – ${inr(v[1])}` : inr(v as number))} />
                    <Legend />
                    <Area dataKey="range" name="Competitor range" stroke="none" fill="var(--chart-6)" fillOpacity={0.25} connectNulls />
                    <Line dataKey="median" name="Competitor median" stroke="var(--chart-2)" strokeWidth={2} dot={false} connectNulls />
                    <Line dataKey="housr" name="Housr" stroke="var(--chart-1)" strokeWidth={2.5} dot connectNulls />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <h2 className="mb-2 text-base font-bold text-ink-primary panel-title">Price index vs target</h2>
              <div className="h-72" role="img" aria-label="Housr price index by night with the target line">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="night" tickFormatter={(d: string) => d.slice(5)} fontSize={11} />
                    <YAxis fontSize={11} domain={['auto', 'auto']} width={40} />
                    <Tooltip formatter={(v: unknown) => idx(v as number)} />
                    <ReferenceLine y={selected.rule.targetIndex ?? 0.85} stroke="var(--chart-3)" strokeDasharray="6 4" label={{ value: 'target', fontSize: 11, fill: 'var(--chart-3)' }} />
                    <ReferenceLine y={1} stroke="var(--border-strong)" />
                    <Line dataKey="index" name="Index" stroke="var(--chart-1)" strokeWidth={2.5} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <h2 className="mb-2 text-base font-bold text-ink-primary panel-title">Competitors sold out by night</h2>
              <div className="h-64" role="img" aria-label="Share of competitors sold out per night">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trend.map((p) => ({ night: p.night, share: p.soldOutShare == null ? null : Math.round(p.soldOutShare * 100) }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="night" tickFormatter={(d: string) => d.slice(5)} fontSize={11} />
                    <YAxis fontSize={11} unit="%" domain={[0, 100]} width={40} />
                    <Tooltip formatter={(v: unknown) => `${v}%`} />
                    <Bar dataKey="share" name="Sold out" fill="var(--chart-4)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="card">
              <h2 className="mb-2 text-base font-bold text-ink-primary panel-title">Rating: Housr vs competitors ({COMP_SITE_LABEL[site]})</h2>
              <div className="h-64" role="img" aria-label="Ratings of Housr and each competitor">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart layout="vertical" data={[
                    { name: 'Housr', rating: selected.housr.rating, housr: true },
                    ...selected.entries.map((e) => ({ name: e.competitor.length > 26 ? `${e.competitor.slice(0, 25)}…` : e.competitor, rating: e.rating, housr: false }))
                  ]}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis type="number" domain={[0, 5]} fontSize={11} />
                    <YAxis type="category" dataKey="name" width={150} fontSize={11} />
                    <Tooltip formatter={(v: unknown) => (v == null ? '—' : `${v}★`)} />
                    <Bar dataKey="rating" name="Rating" fill="var(--chart-3)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-1 text-xs text-ink-muted">Live ratings are read from the same page as the price; until then the tracker's rating is shown.</p>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
