import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatCheckinDate, formatINR, formatTimestamp } from '../../lib/format';
import type { PricingComparisonRow } from '../../lib/metrics';
import type { DataState } from '../../hooks/usePricingRecords';
import { DataStateBadge } from '../ui/DataStateBadge';

type SortKey = 'property' | 'city' | 'checkin' | 'housr' | 'lowest' | 'capturedAt';

const otaLabels = {
  housr: 'Housr',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo'
} as const;

interface PricingTableProps {
  data: PricingComparisonRow[];
  dataState: DataState;
  updatedAt?: string | null;
  onPropertyClick?: (row: PricingComparisonRow) => void;
}

function priceFor(row: PricingComparisonRow, site: 'housr' | 'makemytrip' | 'goibibo') {
  return row.records[site]?.final;
}

export function PricingTable({
  data,
  dataState,
  updatedAt,
  onPropertyClick
}: PricingTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('property');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const sortedRows = useMemo(() => [...data].sort((left, right) => {
    let comparison = 0;
    if (sortKey === 'property') comparison = left.property.localeCompare(right.property);
    if (sortKey === 'city') comparison = left.city.localeCompare(right.city);
    if (sortKey === 'checkin') comparison = left.checkin.localeCompare(right.checkin);
    if (sortKey === 'housr') comparison = (priceFor(left, 'housr') ?? -Infinity) - (priceFor(right, 'housr') ?? -Infinity);
    if (sortKey === 'lowest') comparison = (left.lowestOTA?.price ?? -Infinity) - (right.lowestOTA?.price ?? -Infinity);
    if (sortKey === 'capturedAt') comparison = (left.capturedAt ?? '').localeCompare(right.capturedAt ?? '');
    return sortOrder === 'asc' ? comparison : -comparison;
  }), [data, sortKey, sortOrder]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortOrder(current => current === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setSortOrder('asc');
    }
  };

  const sortButton = (key: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => toggleSort(key)}
      className="inline-flex items-center gap-1 rounded text-left font-semibold text-ink-secondary hover:text-ink-primary focus-visible:outline"
      aria-label={`Sort by ${label}`}
      aria-pressed={sortKey === key}
    >
      {label}
      {sortKey === key && (sortOrder === 'asc'
        ? <ChevronUp aria-hidden="true" size={14} />
        : <ChevronDown aria-hidden="true" size={14} />)}
    </button>
  );

  return (
    <section className="overflow-hidden rounded-lg border border-line bg-surface-1" aria-label="Pricing comparison">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink-primary panel-title">Pricing observations</h2>
        <DataStateBadge state={dataState} updatedAt={updatedAt} compact />
      </div>
      <div className="max-w-full overflow-x-auto focus-visible:outline" tabIndex={0} aria-label="Pricing observations table">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Latest observed OTA prices by property and check-in date</caption>
          <thead className="sticky top-0 z-10 border-b border-line bg-surface-header">
            <tr>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px]">{sortButton('property', 'Property')}</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px]">{sortButton('city', 'City')}</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px]">{sortButton('checkin', 'Check-in')}</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right text-[13px]">{sortButton('housr', 'Housr final')}</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right text-[13px]">MakeMyTrip final</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right text-[13px]">Goibibo final</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px]">{sortButton('lowest', 'Lowest OTA')}</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px]">Housr availability</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px]">{sortButton('capturedAt', 'Captured')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sortedRows.map((row, index) => (
              <tr key={`${row.property}|${row.city}|${row.checkin}|${index}`} className="hover:bg-surface-hover">
                <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-medium text-ink-primary">
                  {onPropertyClick ? (
                    <button
                      type="button"
                      onClick={() => onPropertyClick(row)}
                      className="rounded text-left underline-offset-2 hover:underline focus-visible:outline"
                    >
                      {row.property || 'No data'}
                    </button>
                  ) : row.property || 'No data'}
                </th>
                <td className="whitespace-nowrap px-4 py-3 text-ink-secondary">{row.city || 'No data'}</td>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink-secondary">{formatCheckinDate(row.checkin)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-ink-primary">{formatINR(priceFor(row, 'housr'))}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-ink-primary">{formatINR(priceFor(row, 'makemytrip'))}</td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-ink-primary">{formatINR(priceFor(row, 'goibibo'))}</td>
                <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                  {row.lowestOTA
                    ? <span className="font-semibold text-ink-primary">{formatINR(row.lowestOTA.price)} <span className="text-xs text-ink-secondary">({otaLabels[row.lowestOTA.site]})</span></span>
                    : <span className="text-ink-muted">No data</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <span className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${
                    row.housrAvailability === 'available'
                      ? 'bg-semantic-success-subtle text-success-fg'
                      : row.housrAvailability === 'sold_out'
                        ? 'bg-semantic-danger-subtle text-danger-fg'
                        : 'bg-surface-hover text-ink-secondary'
                  }`}>
                    {row.housrAvailability === 'available'
                      ? 'Available'
                      : row.housrAvailability === 'sold_out' ? 'Sold out' : 'Unknown'}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-ink-secondary">
                  {formatTimestamp(row.capturedAt)}
                </td>
              </tr>
            ))}
            {sortedRows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-sm text-ink-muted">No data</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
