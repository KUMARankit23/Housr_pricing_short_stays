import { useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { ArrowDownRight, ArrowUpRight, BedDouble, ExternalLink, Crown, Scale, Ban, Search } from 'lucide-react';
import type { PricingRecord } from '../../types/pricing';
import type { PropertyView } from '../../hooks/usePricingRecords';
import { availabilityOf, derivePricingComparison, type OTA, type PricingComparisonRow } from '../../lib/metrics';
import { formatINR, fmtCompactINR } from '../../lib/format';
import { useStayDate } from '../../hooks/stayDateContext';
import { addDays, checkinDay, formatShortDay } from '../../lib/stayDate';
import { useReviews } from '../../hooks/useReviews';
import { PropertyReviews } from '../reviews/PropertyReviews';
import { PropertyPhoto } from '../brand/PropertyPhoto';
import { DownloadMenu } from '../ui/DownloadButton';
import { csvFileName, downloadCsv, type CsvColumn } from '../../lib/csv';
import { AVAILABILITY_TEXT, stayFilePart } from '../../lib/pricingExport';

const OTAS: OTA[] = ['housr', 'makemytrip', 'goibibo'];
const OTA_LABEL: Record<OTA, string> = { housr: 'Housr', makemytrip: 'MakeMyTrip', goibibo: 'Goibibo' };
const OTA_COLOR: Record<OTA, string> = { housr: 'var(--chart-1)', makemytrip: 'var(--chart-2)', goibibo: 'var(--chart-3)' };
const TREND_NIGHTS = 14;

type Position = 'cheapest' | 'close' | 'above' | 'na';
const POSITION_CSV: Record<Position, string> = { cheapest: 'cheapest', close: 'within 5%', above: 'above market', na: 'no comparison' };
const POSITION_META: Record<Position, { label: string; color: string }> = {
  cheapest: { label: 'We are cheapest', color: 'var(--chart-3)' },
  close: { label: 'About the same', color: 'var(--chart-4)' },
  above: { label: 'We cost more', color: 'var(--chart-1)' },
  na: { label: 'Can’t compare yet', color: 'var(--border-strong)' }
};

function priceOf(row: PricingComparisonRow, ota: OTA): number | null {
  const record = row.records[ota];
  if (!record || availabilityOf(record) !== 'available') return null;
  return typeof record.final === 'number' && Number.isFinite(record.final) ? record.final : null;
}

function positionOf(row: PricingComparisonRow): { position: Position; gap: number | null; gapPct: number | null; market: number | null; marketSite: OTA | null } {
  const housr = priceOf(row, 'housr');
  const competitors = (['makemytrip', 'goibibo'] as const)
    .map(ota => ({ ota, price: priceOf(row, ota) }))
    .filter((v): v is { ota: 'makemytrip' | 'goibibo'; price: number } => v.price !== null)
    .sort((a, b) => a.price - b.price);
  const lowest = competitors[0] ?? null;
  if (housr === null || !lowest) return { position: 'na', gap: null, gapPct: null, market: lowest?.price ?? null, marketSite: lowest?.ota ?? null };
  const market = lowest.price;
  const gap = housr - market;
  const gapPct = market > 0 ? gap / market : null;
  const marketSite = lowest.ota;
  if (gap <= 0) return { position: 'cheapest', gap, gapPct, market, marketSite };
  if (gapPct !== null && gapPct <= 0.05) return { position: 'close', gap, gapPct, market, marketSite };
  return { position: 'above', gap, gapPct, market, marketSite };
}

function urlFor(property: PropertyView | undefined, ota: OTA): string | undefined {
  if (!property) return undefined;
  return ota === 'housr' ? property.housrUrl : ota === 'makemytrip' ? property.mmtUrl : property.goibiboUrl;
}

const average = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

interface TooltipPayloadItem { name?: string; value?: number | string; color?: string; dataKey?: string | number }
function PriceTooltip({ active, payload, label }: { active?: boolean; payload?: TooltipPayloadItem[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="popover min-w-[180px] p-3 text-xs">
      <p className="mb-2 font-semibold text-ink-primary">{label}</p>
      {payload.map(item => (
        <div key={String(item.dataKey)} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-2 text-ink-secondary">
            <span className="ota-dot" style={{ background: item.color }} />{item.name}
          </span>
          <span className="font-semibold tabular-nums text-ink-primary">
            {typeof item.value === 'number' ? formatINR(item.value) : 'No data'}
          </span>
        </div>
      ))}
    </div>
  );
}

interface TonightInsightsProps {
  /** Records for the selected night/range */
  records: PricingRecord[];
  /** All records, for the multi-night trend */
  allRecords: PricingRecord[];
  properties: PropertyView[];
}

export function TonightInsights({ records, allRecords, properties }: TonightInsightsProps) {
  const stay = useStayDate();
  const reviews = useReviews();
  const [query, setQuery] = useState('');
  const [boardFilter, setBoardFilter] = useState<Position | 'all'>('all');

  const propertyByName = useMemo(() => {
    const map = new Map<string, PropertyView>();
    for (const property of properties) map.set(property.name.trim().toLowerCase(), property);
    return map;
  }, [properties]);

  // Latest stay per property within the selection
  const rows = useMemo(() => {
    const latest = new Map<string, PricingComparisonRow>();
    for (const row of derivePricingComparison(records)) {
      const key = `${row.property}|${row.city}`;
      const current = latest.get(key);
      if (!current || row.checkin > current.checkin) latest.set(key, row);
    }
    return [...latest.values()].map(row => ({ row, ...positionOf(row) }));
  }, [records]);

  const summary = useMemo(() => {
    const counts: Record<Position, number> = { cheapest: 0, close: 0, above: 0, na: 0 };
    rows.forEach(item => { counts[item.position] += 1; });
    // Comparable = available Housr final AND at least one available OTA final, so both averages are like-for-like.
    const compared = rows.filter(item => item.position !== 'na');
    const housrPrices = compared.map(item => priceOf(item.row, 'housr')).filter((v): v is number => v !== null);
    const marketPrices = compared.map(item => item.market).filter((v): v is number => v !== null);
    const gaps = compared.map(item => item.gapPct).filter((v): v is number => v !== null);
    let soldOut = 0;
    let pairs = 0;
    rows.forEach(({ row }) => OTAS.forEach(ota => {
      const record = row.records[ota];
      if (!record) return;
      pairs += 1;
      if (availabilityOf(record) === 'sold_out') soldOut += 1;
    }));
    return {
      counts,
      compared: compared.length,
      avgHousr: average(housrPrices),
      avgMarket: average(marketPrices),
      avgGapPct: average(gaps),
      soldOut,
      pairs
    };
  }, [rows]);

  const barData = useMemo(() => rows
    .map(({ row }) => ({
      property: row.property,
      city: row.city,
      name: row.property.replace(/^Housr\s+/i, ''),
      housr: priceOf(row, 'housr'),
      makemytrip: priceOf(row, 'makemytrip'),
      goibibo: priceOf(row, 'goibibo')
    }))
    .filter(item => item.housr !== null || item.makemytrip !== null || item.goibibo !== null)
    .sort((a, b) => (b.housr ?? 0) - (a.housr ?? 0)), [rows]);

  // Average final price per OTA for each of the last N nights ending at the selection
  const trendData = useMemo(() => {
    const end = stay.mode === 'night' ? stay.night : stay.to;
    const nights = Array.from({ length: TREND_NIGHTS }, (_, i) => addDays(end, i - TREND_NIGHTS + 1));
    const byNight = new Map<string, PricingRecord[]>();
    for (const record of allRecords) {
      const day = checkinDay(record.checkin);
      if (!day) continue;
      if (!byNight.has(day)) byNight.set(day, []);
      byNight.get(day)!.push(record);
    }
    return nights.map(night => {
      const comps = derivePricingComparison(byNight.get(night) ?? []);
      const point: Record<string, string | number | null> = { night, label: formatShortDay(night) };
      OTAS.forEach(ota => {
        point[ota] = average(comps.map(row => priceOf(row, ota)).filter((v): v is number => v !== null));
      });
      return point;
    });
  }, [allRecords, stay.mode, stay.night, stay.to]);
  const trendHasData = trendData.some(point => OTAS.some(ota => point[ota] !== null));

  const donutData = (Object.keys(POSITION_META) as Position[])
    .map(position => ({ position, name: POSITION_META[position].label, value: summary.counts[position] }))
    .filter(item => item.value > 0);

  const board = rows
    .filter(item => boardFilter === 'all' || item.position === boardFilter)
    .filter(item => !query.trim() || `${item.row.property} ${item.row.city}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (b.gap ?? -Infinity) - (a.gap ?? -Infinity));

  const stayPart = stayFilePart(stay);
  const comparableNote = `${summary.compared} comparable ${summary.compared === 1 ? 'property' : 'properties'} (available Housr price and at least one available MakeMyTrip or Goibibo price)`;
  const heroStats = [
    {
      label: 'Our average price',
      value: summary.avgHousr === null ? '—' : formatINR(summary.avgHousr),
      raw: summary.avgHousr,
      formula: 'Mean of the Housr final price (after discounts and taxes) over comparable properties only, so it is like-for-like with Avg lowest OTA.',
      included: comparableNote
    },
    {
      label: 'Cheapest other site (avg)',
      value: summary.avgMarket === null ? '—' : formatINR(summary.avgMarket),
      raw: summary.avgMarket,
      formula: 'Mean of the lowest available MakeMyTrip or Goibibo final price over comparable properties.',
      included: comparableNote
    },
    {
      label: 'We cost more by',
      value: summary.avgGapPct === null ? '—' : `${summary.avgGapPct > 0 ? '+' : ''}${(summary.avgGapPct * 100).toFixed(1)}%`,
      raw: summary.avgGapPct === null ? null : summary.avgGapPct * 100,
      formula: 'Mean of (Housr final − lowest OTA final) ÷ lowest OTA final × 100 per comparable property. Positive = Housr is dearer.',
      included: comparableNote
    },
    {
      label: 'Sold out',
      value: `${summary.soldOut} / ${summary.pairs}`,
      raw: summary.soldOut,
      formula: 'Sold-out listings ÷ all captured listings (latest capture per property and site).',
      included: `${rows.length} ${rows.length === 1 ? 'property' : 'properties'}, ${summary.pairs} captured listings`
    }
  ];

  type KpiRow = { metric: string; value: number | string | null; formula: string; included: string };
  const kpiRows: KpiRow[] = [
    ...heroStats.map(stat => ({ metric: stat.label === 'We cost more by' ? 'We cost more by (%)' : stat.label, value: stat.raw, formula: stat.formula, included: stat.included })),
    { metric: 'Prices checked', value: summary.pairs, formula: 'Listings captured (latest per property and site).', included: `${rows.length} properties` },
    { metric: 'We are cheapest', value: summary.counts.cheapest, formula: 'Comparable properties where Housr final ≤ lowest OTA final.', included: comparableNote },
    { metric: 'About the same (within 5%)', value: summary.counts.close, formula: 'Comparable properties where Housr final is above the lowest OTA final by at most 5%.', included: comparableNote },
    { metric: 'We cost more (over 5%)', value: summary.counts.above, formula: 'Comparable properties where Housr final is more than 5% above the lowest OTA final.', included: comparableNote },
    { metric: 'Can’t compare yet', value: summary.counts.na, formula: 'Properties missing an available Housr price or any available OTA price.', included: `${rows.length} properties tracked` }
  ];
  const KPI_COLUMNS: CsvColumn<KpiRow>[] = [
    { header: 'Metric', value: r => r.metric },
    { header: 'Value', value: r => r.value },
    { header: 'Formula', value: r => r.formula },
    { header: 'Properties included', value: r => r.included }
  ];

  type BoardItem = (typeof board)[number];
  const siteAvailability = (item: BoardItem, ota: OTA) => {
    const record = item.row.records[ota];
    return record ? AVAILABILITY_TEXT[availabilityOf(record)] : 'Not captured';
  };
  const BOARD_COLUMNS: CsvColumn<BoardItem>[] = [
    { header: 'Property', value: i => i.row.property },
    { header: 'City', value: i => i.row.city },
    { header: 'Check-in', value: i => checkinDay(i.row.checkin) ?? i.row.checkin },
    { header: 'Housr final', value: i => priceOf(i.row, 'housr') },
    { header: 'MakeMyTrip final', value: i => priceOf(i.row, 'makemytrip') },
    { header: 'Goibibo final', value: i => priceOf(i.row, 'goibibo') },
    { header: 'Lowest OTA site', value: i => (i.marketSite ? OTA_LABEL[i.marketSite] : '') },
    { header: 'Lowest OTA final', value: i => i.market },
    { header: 'Gap (INR)', value: i => i.gap },
    { header: 'Gap %', value: i => (i.gapPct === null ? null : i.gapPct * 100) },
    { header: 'Position', value: i => POSITION_CSV[i.position] },
    { header: 'Housr availability', value: i => siteAvailability(i, 'housr') },
    { header: 'MakeMyTrip availability', value: i => siteAvailability(i, 'makemytrip') },
    { header: 'Goibibo availability', value: i => siteAvailability(i, 'goibibo') }
  ];

  type BarItem = (typeof barData)[number];
  const BAR_COLUMNS: CsvColumn<BarItem>[] = [
    { header: 'Property', value: b => b.property },
    { header: 'City', value: b => b.city },
    { header: 'Housr final', value: b => b.housr },
    { header: 'MakeMyTrip final', value: b => b.makemytrip },
    { header: 'Goibibo final', value: b => b.goibibo }
  ];

  type TrendItem = (typeof trendData)[number];
  const TREND_COLUMNS: CsvColumn<TrendItem>[] = [
    { header: 'Night', value: t => t.night },
    { header: 'Avg Housr final', value: t => t.housr },
    { header: 'Avg MakeMyTrip final', value: t => t.makemytrip },
    { header: 'Avg Goibibo final', value: t => t.goibibo }
  ];
  const trendPart = trendData.length ? `${trendData[0].night}_to_${trendData[trendData.length - 1].night}` : stayPart;
  const boardFiltered = boardFilter !== 'all' || query.trim() !== '';


  return (
    <div className="space-y-6">
      {/* HERO */}
      <section className="hero rise p-6 sm:p-8" aria-labelledby="tonight-hero">
        <div className="relative z-10 grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-center">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">
              {stay.mode === 'night' ? (stay.isTonight ? 'Tonight' : 'Chosen night') : 'Chosen dates'} · {stay.label}
            </p>
            <h2 id="tonight-hero" className="mt-3 text-2xl font-extrabold leading-tight sm:text-3xl">
              {summary.compared > 0 ? (
                <>Housr is the cheapest place to book for <span className="text-[#7FE3D9]">{summary.counts.cheapest}</span> of {summary.compared} properties</>
              ) : (
                <>Watching {rows.length} {rows.length === 1 ? 'property' : 'properties'}. Waiting for prices from other sites to compare.</>
              )}
            </h2>
            <p className="mt-3 max-w-xl text-sm text-white/75">
              Prices are for one night and include discounts and taxes. We compare our price with the cheapest price on MakeMyTrip or Goibibo.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3">
            {heroStats.map(stat => (
              <div key={stat.label} title={`${stat.formula} Includes ${stat.included}.`} className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm transition-colors hover:bg-white/15">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-white/65">{stat.label}</dt>
                <dd className="mt-1 text-xl font-bold tabular-nums">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <div className="flex justify-end">
        <DownloadMenu
          label="Download CSV"
          items={[
            {
              label: 'KPI summary',
              description: 'Every headline number with its formula',
              disabled: rows.length === 0,
              onSelect: () => downloadCsv(csvFileName('overview-kpis', stayPart), KPI_COLUMNS, kpiRows)
            },
            {
              label: 'Property board',
              description: boardFiltered ? `${board.length} properties matching the board filters` : `${board.length} properties`,
              disabled: board.length === 0,
              onSelect: () => downloadCsv(csvFileName('overview-property-board', stayPart, boardFilter !== 'all' && POSITION_CSV[boardFilter], query.trim() && 'filtered'), BOARD_COLUMNS, board)
            },
            {
              label: 'Final price by property',
              description: 'Chart data, available listings only',
              disabled: barData.length === 0,
              onSelect: () => downloadCsv(csvFileName('overview-price-by-property', stayPart), BAR_COLUMNS, barData)
            },
            {
              label: 'Average price by stay night',
              description: `Last ${TREND_NIGHTS} nights trend`,
              disabled: !trendHasData,
              onSelect: () => downloadCsv(csvFileName('overview-stay-night-trend', trendPart), TREND_COLUMNS, trendData)
            }
          ]}
        />
      </div>

      {/* KPI TILES */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Price position summary">
        {[
          { key: 'cheapest', icon: Crown, label: 'We are cheapest', value: summary.counts.cheapest, hint: 'Our price is the lowest', tint: 'var(--brand-mint)', color: 'var(--brand-teal)' },
          { key: 'close', icon: Scale, label: 'About the same', value: summary.counts.close, hint: 'At most 5% more than the cheapest', tint: 'var(--brand-lilac)', color: 'var(--brand-purple)' },
          { key: 'above', icon: ArrowUpRight, label: 'We cost more', value: summary.counts.above, hint: 'More than 5% above the cheapest', tint: 'var(--brand-blush)', color: 'var(--brand-coral)' },
          { key: 'sold', icon: Ban, label: 'Sold out', value: summary.soldOut, hint: `out of ${summary.pairs} prices checked`, tint: 'var(--neutral-bg)', color: 'var(--text-secondary)' }
        ].map(tile => {
          const Icon = tile.icon;
          const filterable = tile.key !== 'sold';
          return (
            <button
              key={tile.key}
              type="button"
              disabled={!filterable}
              onClick={() => filterable && setBoardFilter(current => (current === tile.key ? 'all' : (tile.key as Position)))}
              aria-pressed={filterable ? boardFilter === tile.key : undefined}
              className={`lift group rounded-lg border bg-surface-1 p-5 text-left shadow-sm disabled:cursor-default ${
                boardFilter === tile.key ? 'border-[var(--action-bg)]' : 'border-line'
              }`}
            >
              <div className="flex items-start justify-between">
                <p className="kpi-tile-label">{tile.label}</p>
                <span className="grid h-10 w-10 place-items-center rounded-xl transition-transform duration-200 group-hover:scale-110" style={{ background: tile.tint, color: tile.color }}>
                  <Icon aria-hidden="true" size={20} />
                </span>
              </div>
              <p className="mt-2 text-kpi font-extrabold tabular-nums text-ink-primary">{tile.value}</p>
              <p className="mt-1 text-xs text-ink-muted">{tile.hint}{filterable ? ' · click to show only these' : ''}</p>
            </button>
          );
        })}
      </section>

      {/* CHARTS */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-md font-bold text-ink-primary panel-title">Price of each property</h3>
              <p className="text-xs text-ink-muted">{stay.label} · available listings only</p>
            </div>
            <div className="flex gap-3 text-xs text-ink-secondary">
              {OTAS.map(ota => <span key={ota} className="flex items-center gap-1.5"><span className="ota-dot" data-ota={ota} />{OTA_LABEL[ota]}</span>)}
            </div>
          </div>
          {barData.length === 0 ? (
            <p className="state">No prices to show for these dates.</p>
          ) : (
            <div style={{ height: Math.max(280, barData.length * 34) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} layout="vertical" margin={{ left: 8, right: 16 }} barGap={2} barCategoryGap="22%">
                  <CartesianGrid horizontal={false} stroke="var(--chart-grid)" />
                  <XAxis type="number" tickFormatter={v => fmtCompactINR(Number(v))} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={130} stroke="var(--chart-axis)" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip content={<PriceTooltip />} cursor={{ fill: 'var(--bg-hover)' }} />
                  {OTAS.map(ota => (
                    <Bar key={ota} dataKey={ota} name={OTA_LABEL[ota]} fill={OTA_COLOR[ota]} radius={[0, 6, 6, 0]} maxBarSize={14} animationDuration={700} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm">
          <h3 className="text-md font-bold text-ink-primary panel-title">Cheaper or dearer?</h3>
          <p className="text-xs text-ink-muted">How many of our properties are cheaper, about the same, or dearer</p>
          {donutData.length === 0 ? (
            <p className="state">No properties yet.</p>
          ) : (
            <div className="relative h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={donutData} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={3} stroke="none" animationDuration={700}>
                    {donutData.map(item => <Cell key={item.position} fill={POSITION_META[item.position].color} />)}
                  </Pie>
                  <Tooltip formatter={(value, name) => [`${value} properties`, String(name)]} contentStyle={{ borderRadius: 12, border: '1px solid var(--border-default)', background: 'var(--bg-surface-2)', color: 'var(--text-primary)' }} />
                  <Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-x-0 top-[38%] text-center">
                <p className="text-2xl font-extrabold text-ink-primary">{rows.length}</p>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">properties</p>
              </div>
            </div>
          )}
        </div>

        <div className="lift rounded-lg border border-line bg-surface-1 p-5 shadow-sm xl:col-span-3">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 className="text-md font-bold text-ink-primary panel-title">Average price, night by night</h3>
              <p className="text-xs text-ink-muted">Last {TREND_NIGHTS} nights · only properties that had a price</p>
            </div>
          </div>
          {!trendHasData ? (
            <p className="state">Not enough history yet. The trend fills in as nightly prices are collected.</p>
          ) : (
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ left: 4, right: 24, top: 24 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="label" stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={v => fmtCompactINR(Number(v))} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} width={64} />
                  <Tooltip content={<PriceTooltip />} />
                  {stay.mode === 'night' && <ReferenceLine x={formatShortDay(stay.night)} stroke="var(--action-bg)" strokeDasharray="4 4" label={{ value: 'Selected', fill: 'var(--action-text)', fontSize: 11, position: 'top' }} />}
                  {OTAS.map(ota => (
                    <Line key={ota} type="monotone" dataKey={ota} name={OTA_LABEL[ota]} stroke={OTA_COLOR[ota]} strokeWidth={2.5}
                      dot={{ r: 3, strokeWidth: 0, fill: OTA_COLOR[ota] }} activeDot={{ r: 6 }} connectNulls animationDuration={700} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </section>

      {/* PROPERTY BOARD */}
      <section aria-labelledby="board-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="board-heading" className="text-lg font-bold text-ink-primary panel-title">All properties</h3>
            <p className="text-xs text-ink-muted">
              {board.length} of {rows.length} properties · most expensive first · click ↗ to open the listing
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search properties</span>
              <Search aria-hidden="true" size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
              <input className="input h-9 w-56 rounded-full pl-9" placeholder="Search property or city" value={query} onChange={event => setQuery(event.target.value)} />
            </label>
            {(['all', 'cheapest', 'close', 'above', 'na'] as const).map(key => (
              <button key={key} type="button" className="chip" aria-pressed={boardFilter === key} onClick={() => setBoardFilter(key)}>
                {key === 'all' ? 'All' : POSITION_META[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {board.map(({ row, position, gap, gapPct }) => {
            const property = propertyByName.get(row.property.trim().toLowerCase());
            const prices = OTAS.map(ota => ({ ota, price: priceOf(row, ota), record: row.records[ota] }));
            const lowest = Math.min(...prices.map(p => p.price ?? Infinity));
            return (
              <article key={`${row.property}|${row.city}`} className="lift rise group relative overflow-hidden rounded-lg border border-line bg-surface-1 p-5 shadow-sm">
                <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1" style={{ background: POSITION_META[position].color }} />
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                  <PropertyPhoto name={row.property} variant="avatar" className="h-12 w-12 rounded-xl" />
                  <div className="min-w-0">
                    <h4 className="truncate text-md font-bold text-ink-primary">{row.property}</h4>
                    <p className="flex items-center gap-1.5 text-xs text-ink-muted">
                      <BedDouble aria-hidden="true" size={13} /> {row.city} · check-in {formatShortDay(checkinDay(row.checkin) ?? row.checkin)}
                    </p>
                  </div>
                  </div>
                  <span className="badge shrink-0" data-tone={position === 'cheapest' ? 'success' : position === 'above' ? 'danger' : position === 'close' ? 'info' : 'neutral'}>
                    {position === 'na' ? 'Can’t compare' : gap !== null && gap <= 0
                      ? <><ArrowDownRight aria-hidden="true" size={12} /> {formatINR(Math.abs(gap))} cheaper</>
                      : <><ArrowUpRight aria-hidden="true" size={12} /> {formatINR(gap ?? 0)} more ({((gapPct ?? 0) * 100).toFixed(0)}%)</>}
                  </span>
                </div>
                <ul className="mt-4 space-y-2">
                  {prices.map(({ ota, price, record }) => {
                    const url = urlFor(property, ota);
                    const status = record ? availabilityOf(record) : null;
                    const isLowest = price !== null && price === lowest;
                    return (
                      <li key={ota} className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 transition-colors ${isLowest ? 'bg-[var(--brand-mint)]' : 'bg-[var(--bg-hover)]'}`}>
                        <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-ink-secondary">
                          <span className="ota-dot" data-ota={ota} />{OTA_LABEL[ota]}
                          {isLowest && <span className="rounded-full bg-[var(--brand-teal)] px-1.5 text-[10px] font-bold text-white">CHEAPEST</span>}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-bold tabular-nums text-ink-primary">
                            {price !== null ? formatINR(price) : status === 'sold_out' ? 'Sold out' : record ? 'No price' : 'Not checked'}
                          </span>
                          {url ? (
                            <a href={url} target="_blank" rel="noopener noreferrer" className="icon-btn h-7 w-7" aria-label={`Open ${row.property} on ${OTA_LABEL[ota]}`} title={`Open on ${OTA_LABEL[ota]}`}>
                              <ExternalLink aria-hidden="true" size={14} />
                            </a>
                          ) : (
                            <span className="h-7 w-7" title="No link saved. Add it in More → Properties & links" aria-hidden="true" />
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <PropertyReviews snapshots={reviews.byProperty(row.property)} />
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
