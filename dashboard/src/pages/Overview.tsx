import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Building2, CheckCircle, Clock, Database, HelpCircle, Percent, Tag, XCircle } from 'lucide-react';
import { KPICard } from '../components/cards/KPICard';
import { PriceComparisonChart } from '../components/charts/PriceComparisonChart';
import { TrendChart } from '../components/charts/TrendChart';
import { DataStateBadge } from '../components/ui/DataStateBadge';
import { StayDateBar, NoStayData } from '../components/filters/StayDateBar';
import { TonightInsights } from '../components/analytics/TonightInsights';
import { usePricingRecords, useProperties } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import {
  availabilityOf,
  deriveLatestAvailabilityRows,
  deriveLatestChartRows,
  deriveOverviewMetrics,
  derivePriceGapSummary,
  derivePricingComparison,
  deriveTrendData,
  type Availability,
  type OTA,
  type LatestAvailabilityRow,
  type PriceGapRow
} from '../lib/metrics';
import { formatCheckinDate, formatINR, formatNumber, formatPercent, formatTimestamp } from '../lib/format';
import type { PricingRecord } from '../types/pricing';
import type { DataState, PropertyView } from '../hooks/usePricingRecords';
import { DownloadMenu } from '../components/ui/DownloadButton';
import { csvFileName, downloadCsv, type CsvColumn } from '../lib/csv';
import { OTA_NAMES, stayFilePart } from '../lib/pricingExport';

interface MetricExportRow { metric: string; value: number | string | null; formula: string; included: string }
const METRIC_COLUMNS: CsvColumn<MetricExportRow>[] = [
  { header: 'Metric', value: r => r.metric },
  { header: 'Value', value: r => r.value },
  { header: 'Formula', value: r => r.formula },
  { header: 'Properties included', value: r => r.included }
];
const GAP_COLUMNS: CsvColumn<PriceGapRow>[] = [
  { header: 'Property', value: g => g.property },
  { header: 'City', value: g => g.city },
  { header: 'Check-in', value: g => g.checkin },
  { header: 'Housr final', value: g => g.housrPrice },
  { header: 'Lowest competitor site', value: g => OTA_NAMES[g.competitorOTA] },
  { header: 'Lowest competitor final', value: g => g.competitorPrice },
  { header: 'Price gap (INR)', value: g => g.gap },
  { header: 'Gap %', value: g => g.gapPercent }
];

interface OverviewProps {
  onViewAll?: () => void;
  onOpenProperty?: (gap: PriceGapRow) => void;
  onCloseProperty?: () => void;
}

const otaLabels: Record<OTA, string> = {
  housr: 'Housr',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo'
};

const availabilityLabels: Record<Availability, string> = {
  available: 'Available',
  sold_out: 'Sold out',
  unknown: 'Unknown'
};

interface OverviewDetailRow {
  id: string;
  cells: string[];
}

interface OverviewDetailView {
  title: string;
  description: string;
  columns: string[];
  rows: OverviewDetailRow[];
  dataState: DataState;
  updatedAt: string | null;
}

function recordDetailView(
  title: string,
  description: string,
  valueLabel: string,
  records: PricingRecord[],
  dataState: DataState,
  updatedAt: string | null,
  include: (record: PricingRecord) => boolean,
  value: (record: PricingRecord) => string
): OverviewDetailView {
  return {
    title,
    description,
    columns: ['Property', 'City', 'OTA', 'Check-in', 'Captured', valueLabel],
    rows: records.filter(include).map((record, index) => ({
      id: `${record.property}|${record.city}|${record.site}|${record.checkin}|${record.capturedAt}|${index}`,
      cells: [
        record.property || 'No data',
        record.city || 'No data',
        otaLabels[record.site],
        formatCheckinDate(record.checkin),
        formatTimestamp(record.capturedAt),
        value(record)
      ]
    })),
    dataState,
    updatedAt
  };
}

function availabilityDetailRows(rows: LatestAvailabilityRow[]): OverviewDetailRow[] {
  return rows.map(({ propertyId, property, city, site, record, status }) => ({
    id: `${propertyId}|${site}`,
    cells: [
      property || 'No data',
      city || 'No data',
      propertyId || 'No data',
      otaLabels[site],
      availabilityLabels[status],
      formatINR(record.final),
      formatTimestamp(record.capturedAt)
    ]
  }));
}

function latestActivity(records: PricingRecord[]) {
  return [...records]
    .sort((left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt))
    .slice(0, 10);
}

function CombinedDataState({
  pricingState,
  propertyState
}: {
  pricingState: 'LIVE' | 'DEMO' | 'INCOMPLETE' | 'UNAVAILABLE';
  propertyState: 'LIVE' | 'DEMO' | 'INCOMPLETE' | 'UNAVAILABLE';
}) {
  const state = pricingState === 'UNAVAILABLE' || propertyState === 'UNAVAILABLE'
    ? 'UNAVAILABLE'
    : pricingState === 'INCOMPLETE' || propertyState === 'INCOMPLETE'
      ? 'INCOMPLETE'
      : 'LIVE';
  return <DataStateBadge state={state} />;
}

export const Overview: React.FC<OverviewProps> = ({ onViewAll, onOpenProperty, onCloseProperty }) => {
  const stay = useStayDate();
  const pricing = usePricingRecords();
  const propertyResult = useProperties();
  const [selectedGap, setSelectedGap] = useState<PriceGapRow | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<OverviewDetailView | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const records = pricing.data;
  const properties = propertyResult.data;

  // Only stays checking in on the selected night (or inside the selected range)
  const filteredRecords = useMemo(
    () => records.filter(record => stay.matches(record.checkin)),
    [records, stay]
  );

  const comparisonRows = useMemo(() => derivePricingComparison(filteredRecords), [filteredRecords]);
  const chartRows = useMemo(() => deriveLatestChartRows(comparisonRows), [comparisonRows]);
  const gapSummary = useMemo(
    () => derivePriceGapSummary(comparisonRows, properties),
    [comparisonRows, properties]
  );
  const metrics = useMemo(
    () => deriveOverviewMetrics(filteredRecords, properties),
    [filteredRecords, properties]
  );
  const latestAvailabilityRows = useMemo(
    () => deriveLatestAvailabilityRows(filteredRecords, properties),
    [filteredRecords, properties]
  );
  const activity = useMemo(() => latestActivity(filteredRecords), [filteredRecords]);
  useEffect(() => {
    if (!selectedGap && !selectedDetail) {
      returnFocusRef.current?.focus();
      returnFocusRef.current = null;
      return;
    }
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedGap(null);
        setSelectedDetail(null);
        if (selectedGap) onCloseProperty?.();
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCloseProperty, selectedDetail, selectedGap]);

  useEffect(() => {
    const syncDrawerFromHash = () => {
      const query = window.location.hash.split('?')[1] ?? '';
      const params = new URLSearchParams(query);
      const property = params.get('property');
      const city = params.get('city');
      const checkin = params.get('checkin');
      if (!property || !city || !checkin) {
        setSelectedGap(null);
        return;
      }
      setSelectedGap(gapSummary.rows.find(gap =>
        gap.property === property && gap.city === city && gap.checkin === checkin
      ) ?? null);
    };
    syncDrawerFromHash();
    window.addEventListener('hashchange', syncDrawerFromHash);
    return () => window.removeEventListener('hashchange', syncDrawerFromHash);
  }, [gapSummary.rows]);

  const closeDrawer = () => {
    setSelectedGap(null);
    onCloseProperty?.();
  };
  const openDetails = (detail: OverviewDetailView) => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setSelectedDetail(detail);
  };
  const closeDetails = () => setSelectedDetail(null);

  const selectedRow = selectedGap
    ? comparisonRows.find(row =>
      row.property === selectedGap.property
      && row.city === selectedGap.city
      && row.checkin === selectedGap.checkin
    )
    : undefined;
  const selectedTrend = useMemo(
    () => deriveTrendData(records, selectedGap?.property ?? '', selectedGap?.city),
    [records, selectedGap?.property, selectedGap?.city]
  );
  const hasSelectedTrend = Object.values(selectedTrend.observations).some(count => count >= 2);
  const loading = pricing.loading || propertyResult.loading;
  const makeAvailabilityDetail = (status: Availability, title: string): OverviewDetailView => ({
    title,
    description: `Latest observed status for each uniquely matched property–OTA pair. ${formatNumber(metrics.availability.excludedRecords)} source rows were excluded because their property name and city did not uniquely match Property_Master.`,
    columns: ['Property', 'City', 'Property ID', 'OTA', 'Availability', 'Final price', 'Captured'],
    rows: availabilityDetailRows(
      latestAvailabilityRows.filter(row => row.status === status)
        .sort((left, right) => left.property.localeCompare(right.property) || left.site.localeCompare(right.site))
    ),
    dataState: pricing.dataState,
    updatedAt: pricing.updatedAt
  });
  const makeRecordDetail = (
    title: string,
    description: string,
    valueLabel: string,
    include: (record: PricingRecord) => boolean,
    value: (record: PricingRecord) => string
  ) => recordDetailView(
    title,
    description,
    valueLabel,
    records,
    pricing.dataState,
    pricing.updatedAt,
    include,
    value
  );
  const makeAllObservationDetail = () => makeRecordDetail(
    'Pricing observations',
    `All ${formatNumber(records.length)} pricing rows returned by GET /api/pricing. The dashboard requests up to 10,000 records.`,
    'Final price',
    () => true,
    record => formatINR(record.final)
  );
  const metricRows = (): MetricExportRow[] => {
    const pairs = `${metrics.availability.total} latest property–OTA pairs; ${metrics.availability.excludedRecords} unmatched rows excluded`;
    const observations = `${metrics.totalObservations} pricing rows for ${stay.label}`;
    return [
      { metric: 'Total properties', value: metrics.totalProperties, formula: 'Count distinct trimmed property IDs from the properties response.', included: `${properties.length} Property_Master rows` },
      { metric: 'Available OTA pairs', value: metrics.availability.available, formula: 'Latest record per unique property ID and OTA with soldOut = NO.', included: pairs },
      { metric: 'Sold-out OTA pairs', value: metrics.availability.soldOut, formula: 'Latest record per unique property ID and OTA with soldOut = YES.', included: pairs },
      { metric: 'Unknown availability', value: metrics.availability.unknown, formula: 'Latest record per property and OTA whose soldOut is neither YES nor NO.', included: pairs },
      { metric: 'Latest capture', value: metrics.latestCapture ? formatTimestamp(metrics.latestCapture) : null, formula: 'Maximum parsed capturedAt across returned pricing records.', included: observations },
      { metric: 'Total observations', value: metrics.totalObservations, formula: 'Count of pricing records for the selected stay dates.', included: observations },
      { metric: 'Average listed price', value: metrics.averageListed, formula: 'Mean of finite, positive listed prices.', included: observations },
      { metric: 'Average final price', value: metrics.averageFinal, formula: 'Mean of finite, positive final prices.', included: observations },
      { metric: 'Average property discount', value: metrics.averagePropertyDiscount, formula: 'Mean of non-null propertyDiscount values.', included: observations },
      { metric: 'Average coupon amount', value: metrics.averageCouponAmount, formula: 'Mean of non-null couponAmount values.', included: observations },
      { metric: 'Properties priced above lowest OTA', value: gapSummary.aboveCount, formula: 'Comparable properties where Housr final > lowest available competitor final.', included: `${gapSummary.comparedProperties} comparable properties; ${gapSummary.excludedProperties} excluded` }
    ];
  };

  const makeGapDetail = (): OverviewDetailView => ({
    title: 'Price-gap comparisons',
    description: 'Latest comparable positive gaps per uniquely matched property. Formula: max(0, Housr final − lowest available competitor final) for the same property and check-in.',
    columns: ['Property', 'City', 'Check-in', 'Housr final', 'Lowest competitor', 'Price gap', 'Gap'],
    rows: gapSummary.rows.map(gap => ({
      id: `${gap.property}|${gap.city}|${gap.checkin}`,
      cells: [
        gap.property || 'No data',
        gap.city || 'No data',
        formatCheckinDate(gap.checkin),
        formatINR(gap.housrPrice),
        `${otaLabels[gap.competitorOTA]} · ${formatINR(gap.competitorPrice)}`,
        formatINR(gap.gap),
        formatPercent(gap.gapPercent / 100)
      ]
    })),
    dataState: pricing.dataState,
    updatedAt: pricing.updatedAt
  });

  return (
    <div className="mx-auto max-w-content space-y-6 p-4 sm:p-6 lg:p-8">
      <StayDateBar records={records} loading={loading} />
      {!loading && records.length > 0 && filteredRecords.length === 0 && <NoStayData records={records} />}
      {filteredRecords.length > 0 && (
        <TonightInsights records={filteredRecords} allRecords={records} properties={properties} />
      )}
      {loading && (
        <div className="rounded-lg border border-line bg-surface-panel p-4" aria-busy="true">
          <DataStateBadge state="UNAVAILABLE" />
          <p className="mt-3 text-sm text-ink-secondary">Loading pricing and property data…</p>
        </div>
      )}

      {(pricing.error || propertyResult.error) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-semantic-danger/30 bg-semantic-danger-subtle p-4" role="alert">
          <div className="flex items-start gap-2 text-sm text-semantic-danger">
            <AlertCircle aria-hidden="true" size={18} />
            <span>Unable to load all overview data. Retry the unavailable source.</span>
          </div>
          <div className="flex gap-2">
            {pricing.error && (
              <button type="button" onClick={() => void pricing.retry()} className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-primary focus-visible:outline">
                Retry pricing
              </button>
            )}
            {propertyResult.error && (
              <button type="button" onClick={() => void propertyResult.retry()} className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-primary focus-visible:outline">
                Retry properties
              </button>
            )}
          </div>
        </div>
      )}

      {(loading || filteredRecords.length > 0) && (
      <details className="expert-details">
        <summary className="expert-summary">More numbers (for experts)</summary>
        <div className="mt-4 space-y-6">
      <section className="rounded-lg border border-line bg-surface-panel p-4 sm:p-5" aria-labelledby="overview-summary-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="overview-summary-heading" className="text-sm font-semibold text-ink-primary panel-title">Executive overview</h2>
            {gapSummary.comparedProperties > 0 && (
              <p className="mt-2 text-lg font-medium leading-7 text-ink-primary">
                Housr is priced above the lowest OTA on {gapSummary.aboveCount} of {gapSummary.comparedProperties} comparable properties.
              </p>
            )}
            {gapSummary.comparedProperties === 0 && !loading && (
              <p className="mt-2 text-sm text-ink-secondary">Price position is unavailable until comparable Housr and competitor prices are present.</p>
            )}
            <p className="mt-2 text-xs text-ink-muted" title="Price gap = max(0, Housr final price − lowest available competitor final price) for the same property and check-in date. Excludes sold-out, missing-price, and unmatched observations.">
              Price gap formula: max(0, Housr final − lowest available competitor final) for the same check-in.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <CombinedDataState pricingState={pricing.dataState} propertyState={propertyResult.dataState} />
            <DownloadMenu
              items={[
                {
                  label: 'Overview metrics',
                  description: 'Each metric card with its formula',
                  disabled: filteredRecords.length === 0,
                  onSelect: () => downloadCsv(csvFileName('overview-metrics', stayFilePart(stay)), METRIC_COLUMNS, metricRows())
                },
                {
                  label: 'Price-gap comparisons',
                  description: 'Leaderboard rows, biggest gap first',
                  disabled: gapSummary.rows.length === 0,
                  onSelect: () => downloadCsv(csvFileName('overview-price-gaps', stayFilePart(stay)), GAP_COLUMNS, gapSummary.rows)
                }
              ]}
            />
            <button
              type="button"
              onClick={() => openDetails(makeGapDetail())}
              aria-haspopup="dialog"
              className="rounded-md px-2 py-1 text-xs font-medium text-brand hover:bg-brand-subtle focus-visible:outline"
            >
              View comparisons
            </button>
          </div>
        </div>
      </section>

      <section aria-label="Overview metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <KPICard
            title="Total properties"
            value={metrics.totalProperties === null ? 'No data' : formatNumber(metrics.totalProperties)}
            icon={Building2}
            onClick={() => openDetails({
              title: 'Properties in Property_Master',
              description: 'Property rows returned by GET /api/properties. IDs are shown as received and are not changed.',
              columns: ['Property', 'City', 'Property ID', 'Status'],
              rows: [...properties]
                .sort((left, right) => left.name.localeCompare(right.name))
                .map((property: PropertyView) => ({
                  id: property.id || `${property.name}|${property.city}`,
                  cells: [
                    property.name || 'No data',
                    property.city || 'No data',
                    property.id || 'No data',
                    property.active === null ? 'Unknown' : property.active ? 'Active' : 'Inactive'
                  ]
                })),
              dataState: propertyResult.dataState,
              updatedAt: propertyResult.updatedAt
            })}
            color="blue"
            dataState={propertyResult.dataState}
            updatedAt={propertyResult.updatedAt}
            context="Unique non-empty property IDs returned by GET /api/properties."
            formula="Count distinct trimmed property IDs from the properties response."
          />
          <KPICard
            title="Available OTA pairs"
            value={propertyResult.dataState === 'UNAVAILABLE' ? 'No data' : formatNumber(metrics.availability.available)}
            icon={CheckCircle}
            onClick={() => openDetails(makeAvailabilityDetail('available', 'Available OTA pairs'))}
            color="green"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context={`Of ${formatNumber(metrics.availability.total)} latest property–OTA pairs; unmatched rows excluded: ${formatNumber(metrics.availability.excludedRecords)}.`}
            formula="For each unique property ID and OTA, take the latest capturedAt record and count soldOut = NO. Property join requires a unique exact name + city match."
          />
          <KPICard
            title="Sold-out OTA pairs"
            value={propertyResult.dataState === 'UNAVAILABLE' ? 'No data' : formatNumber(metrics.availability.soldOut)}
            icon={XCircle}
            onClick={() => openDetails(makeAvailabilityDetail('sold_out', 'Sold-out OTA pairs'))}
            color="red"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context={`Reconciles with available + unknown to ${formatNumber(metrics.availability.total)} observed pairs.`}
            formula="For each unique property ID and OTA, take the latest capturedAt record and count soldOut = YES."
          />
          <KPICard
            title="Unknown availability"
            value={propertyResult.dataState === 'UNAVAILABLE' ? 'No data' : formatNumber(metrics.availability.unknown)}
            icon={HelpCircle}
            onClick={() => openDetails(makeAvailabilityDetail('unknown', 'Unknown availability OTA pairs'))}
            color="yellow"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context={`Available + sold out + unknown = ${formatNumber(metrics.availability.total)} latest OTA pairs.`}
            formula="Latest property–OTA records whose soldOut value is neither YES nor NO, including unmatched source statuses."
          />
          <KPICard
            title="Latest capture"
            value={metrics.latestCapture ? formatTimestamp(metrics.latestCapture) : 'No data'}
            icon={Clock}
            onClick={() => {
              const latestTime = metrics.latestCapture ? Date.parse(metrics.latestCapture) : Number.NaN;
              openDetails(makeRecordDetail(
                'Latest capture records',
                'Pricing records whose parsed capturedAt timestamp matches the latest timestamp in the returned response.',
                'Final price',
                record => Number.isFinite(latestTime) && Date.parse(record.capturedAt) === latestTime,
                record => formatINR(record.final)
              ));
            }}
            color="yellow"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context="Latest parseable capturedAt value; no explicit successful-capture field is available."
            formula="Maximum parsed capturedAt across returned pricing records."
          />
          <KPICard
            title="Total observations"
            value={formatNumber(metrics.totalObservations)}
            icon={Database}
            onClick={() => openDetails(makeAllObservationDetail())}
            color="blue"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context="Returned pricing rows for the selected stay dates; the dashboard requests up to 10,000 records."
            formula="Count of pricing records returned by GET /api/pricing. This is not a full historical count when the API limit is reached."
          />
          <KPICard
            title="Average listed price"
            value={metrics.averageListed === null ? 'No data' : formatINR(metrics.averageListed)}
            icon={Tag}
            onClick={() => openDetails(makeRecordDetail(
              'Listed-price observations',
              'These finite listed-price values contribute to the displayed mean. Missing, non-finite, zero, and negative values are excluded.',
              'Listed price',
              record => typeof record.listed === 'number' && Number.isFinite(record.listed) && record.listed > 0,
              record => formatINR(record.listed)
            ))}
            color="blue"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context="Mean of non-null listed prices in returned observations."
            formula="Sum of finite listed values divided by their count; records without listed values are excluded."
          />
          <KPICard
            title="Average final price"
            value={metrics.averageFinal === null ? 'No data' : formatINR(metrics.averageFinal)}
            icon={Tag}
            onClick={() => openDetails(makeRecordDetail(
              'Final-price observations',
              'These finite final-price values contribute to the displayed mean. Missing, non-finite, zero, and negative values are excluded.',
              'Final price',
              record => typeof record.final === 'number' && Number.isFinite(record.final) && record.final > 0,
              record => formatINR(record.final)
            ))}
            color="green"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context="Mean of non-null final prices in returned observations."
            formula="Sum of finite final values divided by their count; records without final values are excluded."
          />
          <KPICard
            title="Average property discount"
            value={metrics.averagePropertyDiscount === null ? 'No data' : formatINR(metrics.averagePropertyDiscount)}
            icon={Percent}
            onClick={() => openDetails(makeRecordDetail(
              'Property-discount observations',
              'Finite non-null propertyDiscount values contribute to this mean; missing values are excluded. Coupon amounts are separate.',
              'Property discount',
              record => typeof record.propertyDiscount === 'number' && Number.isFinite(record.propertyDiscount),
              record => formatINR(record.propertyDiscount)
            ))}
            color="yellow"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context="Property discount only; coupon amounts are not included."
            formula="Mean of non-null propertyDiscount values; missing values are excluded."
          />
          <KPICard
            title="Average coupon amount"
            value={metrics.averageCouponAmount === null ? 'No data' : formatINR(metrics.averageCouponAmount)}
            icon={Tag}
            onClick={() => openDetails(makeRecordDetail(
              'Coupon-amount observations',
              'Finite non-null couponAmount values contribute to this mean; missing values are excluded. Property discounts are separate.',
              'Coupon amount',
              record => typeof record.couponAmount === 'number' && Number.isFinite(record.couponAmount),
              record => formatINR(record.couponAmount)
            ))}
            color="yellow"
            dataState={pricing.dataState}
            updatedAt={pricing.updatedAt}
            context="Coupon amount is separate from the average property discount."
            formula="Mean of non-null couponAmount values; missing values are excluded."
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PriceComparisonChart
          data={chartRows}
          title="OTA price comparison"
          dataState={pricing.dataState}
          updatedAt={pricing.updatedAt}
          onOpenDetails={() => openDetails({
            title: 'OTA price comparison data',
            description: 'Final prices represented in the chart for the latest available check-in comparison of each displayed property. Missing or unavailable prices are shown as No data.',
            columns: ['Property', 'Housr final', 'MakeMyTrip final', 'Goibibo final'],
            rows: chartRows.map(row => ({
              id: row.property,
              cells: [
                row.property || 'No data',
                formatINR(row.housr),
                formatINR(row.makemytrip),
                formatINR(row.goibibo)
              ]
            })),
            dataState: pricing.dataState,
            updatedAt: pricing.updatedAt
          })}
        />

        <section className="rounded-lg border border-line bg-surface-panel p-5" aria-labelledby="price-gap-heading">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="price-gap-heading" className="text-lg font-semibold text-ink-primary panel-title">Price-gap leaderboard</h2>
              <p className="mt-1 text-xs text-ink-secondary" title="For each property, use its latest captured comparison with available Housr and competitor final prices for the same check-in. Price gap = max(0, Housr final − lowest competitor final).">
                Formula: max(0, Housr final − lowest competitor final), same property and check-in.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <DataStateBadge state={pricing.dataState} updatedAt={pricing.updatedAt} compact />
              <button
                type="button"
                onClick={() => openDetails(makeGapDetail())}
                aria-haspopup="dialog"
                className="rounded-md px-2 py-1 text-xs font-medium text-brand hover:bg-brand-subtle focus-visible:outline"
              >
                View data
              </button>
            </div>
          </div>
          <p className="mb-3 text-xs text-ink-muted">
          Comparable properties: {formatNumber(gapSummary.comparedProperties)}; excluded for missing or sold-out inputs: {formatNumber(gapSummary.excludedProperties)}.
          </p>
          {gapSummary.rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-muted">No comparable positive price gaps in the returned records.</p>
          ) : (
            <ol className="space-y-2">
              {gapSummary.rows.slice(0, 8).map((gap, index) => {
                const width = Math.max(8, gap.gap / gapSummary.rows[0].gap * 100);
                return (
                  <li key={`${gap.property}|${gap.city}|${gap.checkin}`}>
                    <button
                      type="button"
                      onClick={() => {
                        returnFocusRef.current = document.activeElement instanceof HTMLElement
                          ? document.activeElement
                          : null;
                        setSelectedGap(gap);
                        onOpenProperty?.(gap);
                      }}
                      className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md p-2 text-left hover:bg-surface-hover focus-visible:outline"
                    >
                      <span className="truncate text-sm font-medium text-ink-primary">
                        {index + 1}. {gap.property}
                      </span>
                      <span className="tabular-nums text-sm font-semibold text-ink-primary">{formatINR(gap.gap)}</span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-surface-hover">
                        <span className="block h-full rounded-full bg-brand" style={{ width: `${width}%` }} />
                      </span>
                      <span className="text-right text-xs text-ink-secondary">
                        {otaLabels[gap.competitorOTA]} · {formatPercent(gap.gapPercent / 100)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      <section className="rounded-lg border border-line bg-surface-panel" aria-labelledby="activity-heading">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div>
            <h2 id="activity-heading" className="text-sm font-semibold text-ink-primary panel-title">Recent collection activity</h2>
            <DataStateBadge state={pricing.dataState} updatedAt={pricing.updatedAt} compact />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openDetails(recordDetailView(
                'Recent collection activity',
                'The latest 10 pricing observations currently shown in the Overview activity list.',
                'Final price',
                activity,
                pricing.dataState,
                pricing.updatedAt,
                () => true,
                record => formatINR(record.final)
              ))}
              aria-haspopup="dialog"
              className="rounded-md px-3 py-2 text-sm font-medium text-brand hover:bg-brand-subtle focus-visible:outline"
            >
              View activity data
            </button>
            {onViewAll && (
              <button type="button" onClick={onViewAll} className="rounded-md px-3 py-2 text-sm font-medium text-brand hover:bg-brand-subtle focus-visible:outline">
                View all
              </button>
            )}
          </div>
        </div>
        {activity.length === 0 ? (
          <p className="px-5 py-8 text-sm text-ink-muted">No data</p>
        ) : (
          <ul className="divide-y divide-line px-4 sm:px-5">
            {activity.map((record, index) => (
              <li key={`${record.property}|${record.site}|${record.capturedAt}|${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink-primary">{record.property || 'No data'}</p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    {otaLabels[record.site]} · Check-in {formatCheckinDate(record.checkin)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="tabular-nums text-sm font-semibold text-ink-primary">{formatINR(record.final)}</p>
                  <p className="mt-1 text-xs text-ink-muted">{formatTimestamp(record.capturedAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
        </div>
      </details>)}

      {selectedGap && selectedRow && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={closeDrawer}>
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="property-detail-title"
            className="h-full w-full max-w-xl overflow-y-auto border-l border-line bg-surface-panel p-5 shadow-xl"
            style={{ backgroundColor: 'var(--color-panel)' }}
            onClick={event => event.stopPropagation()}
            onKeyDown={event => {
              if (event.key === 'Escape') closeDrawer();
            }}
          >
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <DataStateBadge state={pricing.dataState} updatedAt={pricing.updatedAt} compact />
                <h2 id="property-detail-title" className="mt-3 text-xl font-semibold text-ink-primary">{selectedGap.property}</h2>
                <p className="mt-1 text-sm text-ink-secondary">{selectedGap.city} · Check-in {formatCheckinDate(selectedGap.checkin)}</p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeDrawer}
                className="rounded-md border border-line px-3 py-2 text-sm text-ink-primary focus-visible:outline"
                aria-label="Close property details"
              >
                Close
              </button>
            </div>
            <p className="mb-4 rounded-md bg-brand-subtle p-3 text-sm text-ink-primary" title="Price gap = max(0, Housr final − lowest available competitor final), for the same property and check-in.">
              Price gap {formatINR(selectedGap.gap)} ({formatPercent(selectedGap.gapPercent / 100)}) versus {otaLabels[selectedGap.competitorOTA]}.
            </p>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(['housr', 'makemytrip', 'goibibo'] as const).map(site => {
                const record = selectedRow.records[site];
                const status = availabilityOf(record);
                const isLowest = selectedRow.lowestOTA?.site === site;
                return (
                  <div
                    key={site}
                    className={`rounded-md border p-3 ${isLowest ? 'border-brand bg-brand-subtle' : 'border-line'}`}
                  >
                    <dt className="text-sm font-semibold text-ink-primary">{otaLabels[site]}</dt>
                    {isLowest && <dd className="mt-1 text-xs font-medium text-brand">Lowest observed price</dd>}
                    <dd className="mt-2 tabular-nums text-base font-semibold text-ink-primary">{formatINR(record?.final)}</dd>
                    <dd className="mt-1 text-xs text-ink-secondary">{availabilityLabels[status]}</dd>
                    <dd className="mt-1 text-xs text-ink-muted">{formatTimestamp(record?.capturedAt)}</dd>
                  </div>
                );
              })}
            </dl>
            {hasSelectedTrend ? (
              <div className="mt-5" data-trend-chart>
                <TrendChart
                  data={selectedTrend.points}
                  observations={selectedTrend.observations}
                  property={selectedGap.property}
                  title="Captured prices by check-in date"
                  dataState={pricing.dataState}
                  updatedAt={pricing.updatedAt}
                />
              </div>
            ) : (
              <p className="mt-5 rounded-md border border-line p-4 text-sm text-ink-muted">
                Insufficient historical data for a price trend.
              </p>
            )}
          </aside>
        </div>
      )}

      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" onClick={closeDetails}>
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="overview-details-title"
            className="h-full w-full max-w-3xl overflow-y-auto border-l border-line bg-surface-panel p-5 shadow-xl"
            style={{ backgroundColor: 'var(--color-panel)' }}
            onClick={event => event.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <DataStateBadge state={selectedDetail.dataState} updatedAt={selectedDetail.updatedAt} compact />
                <h2 id="overview-details-title" className="mt-3 text-xl font-semibold text-ink-primary">
                  {selectedDetail.title}
                </h2>
                <p className="mt-2 text-sm leading-6 text-ink-secondary">{selectedDetail.description}</p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeDetails}
                className="shrink-0 rounded-md border border-line px-3 py-2 text-sm text-ink-primary focus-visible:outline"
                aria-label="Close overview data details"
              >
                Close
              </button>
            </div>
            {selectedDetail.rows.length === 0 ? (
              <p className="rounded-md border border-line p-4 text-sm text-ink-muted">
                No matching data is available for this card.
              </p>
            ) : (
              <div
                role="region"
                aria-label={`${selectedDetail.title} table`}
                tabIndex={0}
                className="max-h-[calc(100vh-12rem)] overflow-auto overscroll-contain rounded-md border border-line focus-visible:outline"
              >
                <table className="w-full min-w-max border-separate border-spacing-0 text-left text-sm">
                  <thead className="text-xs text-ink-secondary">
                    <tr>
                      {selectedDetail.columns.map(column => (
                        <th
                          key={column}
                          scope="col"
                          className="sticky top-0 z-10 border-b border-line bg-surface-header px-3 py-2 font-semibold"
                          style={{ backgroundColor: 'var(--color-panel-muted)' }}
                        >
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {selectedDetail.rows.map(row => (
                      <tr key={row.id} className="hover:bg-surface-hover">
                        {row.cells.map((cell, index) => (
                          <td key={`${row.id}|${index}`} className="max-w-64 px-3 py-2 text-ink-primary">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
