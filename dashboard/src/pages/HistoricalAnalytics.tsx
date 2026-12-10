import { useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { TrendChart } from '../components/charts/TrendChart';
import { DataStateBadge } from '../components/ui/DataStateBadge';
import { usePricingRecords } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { StayDateBar } from '../components/filters/StayDateBar';
import { checkinDay } from '../lib/stayDate';
import { deriveTrendData, availabilityOf } from '../lib/metrics';
import { formatCheckinDate, formatINR, formatTimestamp } from '../lib/format';
import type { PricingRecord } from '../types/pricing';
import { DownloadButton, DownloadMenu } from '../components/ui/DownloadButton';
import { csvFileName, downloadCsv, type CsvColumn } from '../lib/csv';
import { GRANULARITY_LABEL, type Granularity } from '../lib/periods';
import { AVAILABILITY_TEXT, PERIOD_COLUMNS, RAW_RECORD_COLUMNS, derivePeriodAnalytics, type PeriodCityChoice } from '../lib/pricingExport';

const otaLabels = {
  housr: 'Housr',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo'
} as const;

function latestTen(records: PricingRecord[]) {
  return [...records]
    .sort((left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt))
    .slice(0, 10);
}

type TrendPoint = ReturnType<typeof deriveTrendData>['points'][number];
const TREND_COLUMNS: CsvColumn<TrendPoint>[] = [
  { header: 'Check-in', value: p => p.checkin },
  { header: 'Housr final', value: p => p.housr },
  { header: 'MakeMyTrip final', value: p => p.makemytrip },
  { header: 'Goibibo final', value: p => p.goibibo }
];
const OBSERVATION_COLUMNS: CsvColumn<PricingRecord>[] = [
  ...RAW_RECORD_COLUMNS,
  { header: 'Availability', value: record => AVAILABILITY_TEXT[availabilityOf(record)] }
];
const GRANULARITIES: Granularity[] = ['day', 'week', 'month', 'year'];

export const HistoricalAnalytics: React.FC = () => {
  const allRequest = usePricingRecords();
  const stay = useStayDate();
  const request = useMemo(() => ({
    ...allRequest,
    data: allRequest.data.filter(record => {
      const day = checkinDay(record.checkin);
      return day !== null && day >= stay.from && day <= stay.to;
    })
  }), [allRequest, stay.from, stay.to]);
  const [selectedProperty, setSelectedProperty] = useState('');
  const properties = useMemo(
    () => Array.from(new Map(
      request.data
        .filter(record => record.property.trim() && record.city.trim())
        .map(record => {
          const key = JSON.stringify([record.property, record.city]);
          return [key, { key, name: record.property, city: record.city }] as const;
        })
    ).values()),
    [request.data]
  );

  const activeProperty = properties.find(property => property.key === selectedProperty)
    ?? properties[0]
    ?? null;
  const trend = useMemo(
    () => deriveTrendData(request.data, activeProperty?.name ?? '', activeProperty?.city),
    [request.data, activeProperty]
  );
  const availabilityRecords = useMemo(
    () => latestTen(request.data.filter(record =>
      record.property === activeProperty?.name && record.city === activeProperty?.city
    )),
    [request.data, activeProperty]
  );

  const activePropertyKey = activeProperty?.key ?? '';
  const rangePart = `${stay.from}_to_${stay.to}`;

  // Every observation for the selected property in the range (the list below shows the latest 10).
  const propertyObservations = useMemo(
    () => [...request.data.filter(record => record.property === activeProperty?.name && record.city === activeProperty?.city)]
      .sort((left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt)),
    [request.data, activeProperty]
  );

  // Pricing analytics by period
  const [periodCity, setPeriodCity] = useState<PeriodCityChoice>('all');
  const [granularity, setGranularity] = useState<Granularity>('week');
  const rangeRecords = useMemo(() => allRequest.data.filter(record => {
    const day = checkinDay(record.checkin);
    return day !== null && day >= stay.from && day <= stay.to;
  }), [allRequest.data, stay.from, stay.to]);
  const cities = useMemo(
    () => [...new Set(allRequest.data.map(record => record.city.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allRequest.data]
  );
  const cityChoice = periodCity === 'all' || periodCity === 'each' || cities.includes(periodCity) ? periodCity : 'all';
  const periodRows = useMemo(
    () => derivePeriodAnalytics(rangeRecords, cityChoice, granularity),
    [rangeRecords, cityChoice, granularity]
  );

  const selectedKey = properties.some(property => property.key === selectedProperty)
    ? selectedProperty
    : activePropertyKey;

  return (
    <div className="mx-auto max-w-content space-y-5 p-4 sm:p-6 lg:p-8">
      <StayDateBar records={allRequest.data} loading={allRequest.loading} forceRange />
      {request.error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border/30 bg-semantic-danger-subtle p-4" role="alert">
          <div className="flex items-start gap-2 text-sm text-danger-fg">
            <AlertCircle aria-hidden="true" size={18} />
            <span>Historical pricing data could not be loaded.</span>
          </div>
          <button type="button" onClick={() => void request.retry()} className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-primary focus-visible:outline">
            Retry
          </button>
        </div>
      )}

      <section className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-line bg-surface-1 p-4">
        <label className="block min-w-0 flex-1 sm:max-w-md">
          <span className="mb-1 block text-[13px] font-medium text-ink-secondary">Property</span>
          <select
            aria-label="Select property for historical analytics"
            value={selectedKey}
            onChange={event => setSelectedProperty(event.target.value)}
            className="h-10 w-full rounded-md border border-line bg-surface-1 px-3 text-sm text-ink-primary focus-visible:outline"
            disabled={properties.length === 0}
          >
            {properties.length === 0 && <option value="">No data</option>}
            {properties.map(property => (
              <option key={property.key} value={property.key}>{property.name} · {property.city}</option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadMenu
            items={[
              {
                label: 'Price trend',
                description: 'Final price per check-in night for the selected property',
                disabled: trend.points.length === 0,
                onSelect: () => downloadCsv(csvFileName('price-trend', activeProperty?.name, activeProperty?.city, rangePart), TREND_COLUMNS, trend.points)
              },
              {
                label: `Observations (${propertyObservations.length})`,
                description: 'Every captured row for the selected property in this range',
                disabled: propertyObservations.length === 0,
                onSelect: () => downloadCsv(csvFileName('observations', activeProperty?.name, activeProperty?.city, rangePart), OBSERVATION_COLUMNS, propertyObservations)
              }
            ]}
          />
          <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
        </div>
      </section>

      <section className="rounded-lg border border-line bg-surface-1 p-4" aria-labelledby="period-analytics-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 id="period-analytics-heading" className="text-sm font-semibold text-ink-primary panel-title">Pricing analytics by period</h2>
            <p
              className="mt-1 text-xs text-ink-secondary"
              title="Buckets use the check-in date. Averages and gap % use comparable property-nights only (available Housr final and an available MakeMyTrip or Goibibo final); sold-out prices never count. Gap % = (Housr final − lowest OTA final) ÷ lowest OTA final × 100."
            >
              One row per {granularity}{cityChoice === 'each' ? ' and city' : ''} by check-in date, {stay.label}. Averages use available prices on comparable property-nights only.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="mb-1 block text-[13px] font-medium text-ink-secondary">City</span>
              <select className="select h-10" value={cityChoice} onChange={event => setPeriodCity(event.target.value)}>
                <option value="all">All cities (combined)</option>
                <option value="each">Each city separately</option>
                {cities.map(city => <option key={city} value={city}>{city}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[13px] font-medium text-ink-secondary">Group by</span>
              <select className="select h-10" value={granularity} onChange={event => setGranularity(event.target.value as Granularity)}>
                {GRANULARITIES.map(g => <option key={g} value={g}>{GRANULARITY_LABEL[g]}</option>)}
              </select>
            </label>
            <DownloadButton
              rowCount={periodRows.length}
              label={`Download CSV (${periodRows.length} ${periodRows.length === 1 ? 'row' : 'rows'})`}
              onDownload={() => downloadCsv(
                csvFileName('pricing-analytics', GRANULARITY_LABEL[granularity], cityChoice === 'all' ? 'all-cities' : cityChoice === 'each' ? 'by-city' : cityChoice, rangePart),
                PERIOD_COLUMNS,
                periodRows
              )}
            />
          </div>
        </div>
      </section>

      {request.loading ? (
        <div className="rounded-lg border border-line bg-surface-1 p-8 text-sm text-ink-secondary" aria-busy="true">
          Loading historical pricing data…
        </div>
      ) : (
        <>
          <TrendChart
            data={trend.points}
            observations={trend.observations}
            property={activeProperty ? `${activeProperty.name} · ${activeProperty.city}` : undefined}
            dataState={request.dataState}
            updatedAt={request.updatedAt}
          />

          <section className="rounded-lg border border-line bg-surface-1" aria-labelledby="availability-history-heading">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 id="availability-history-heading" className="text-sm font-semibold text-ink-primary panel-title">Latest availability observations</h2>
              <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
            </div>
            {availabilityRecords.length === 0 ? (
              <p className="p-5 text-sm text-ink-muted">No data for this property.</p>
            ) : (
              <ul className="divide-y divide-line px-4">
                {availabilityRecords.map((record, index) => {
                  const status = availabilityOf(record);
                  return (
                    <li key={`${record.site}|${record.capturedAt}|${index}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-ink-primary">{otaLabels[record.site]}</p>
                        <p className="mt-1 text-xs text-ink-secondary">Check-in {formatCheckinDate(record.checkin)} · {formatTimestamp(record.capturedAt)}</p>
                      </div>
                      <div className="text-right">
                        <p className={`text-sm font-semibold ${
                          status === 'available' ? 'text-success-fg'
                            : status === 'sold_out' ? 'text-danger-fg' : 'text-ink-secondary'
                        }`}>
                          {status === 'available' ? 'Available' : status === 'sold_out' ? 'Sold out' : 'Unknown'}
                        </p>
                        <p className="mt-1 tabular-nums text-xs text-ink-secondary">{formatINR(record.final)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
};


