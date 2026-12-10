import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle, FileText, Calendar } from 'lucide-react';
import { DataStateBadge } from '../components/ui/DataStateBadge';
import { usePricingRecords } from '../hooks/usePricingRecords';
import { availabilityOf } from '../lib/metrics';
import { formatINR, formatNumber, formatTimestamp } from '../lib/format';
import { pricingService } from '../services/pricingService';
import type { PricingRecord } from '../types/pricing';
import { DownloadButton } from '../components/ui/DownloadButton';
import { csvFileName, downloadCsv, type CsvColumn } from '../lib/csv';
import { AVAILABILITY_TEXT, RAW_RECORD_COLUMNS } from '../lib/pricingExport';
import { istDay } from '../lib/periods';

type SiteFilter = 'all' | PricingRecord['site'];
type StatusFilter = 'all' | 'valid' | 'warning';

const otaLabels: Record<PricingRecord['site'], string> = {
  housr: 'Housr',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo'
};

function isValid(record: PricingRecord): boolean {
  return availabilityOf(record) !== 'unknown'
    && pricingService.validatePricingRecord(record).length === 0;
}

const EXPORT_COLUMNS: CsvColumn<PricingRecord>[] = [
  ...RAW_RECORD_COLUMNS,
  { header: 'Availability', value: record => AVAILABILITY_TEXT[availabilityOf(record)] },
  {
    header: 'Data checks',
    value: record => {
      const warnings = pricingService.validatePricingRecord(record);
      if (warnings.length > 0) return warnings.join('; ');
      return availabilityOf(record) === 'unknown' ? 'Availability is unknown.' : 'No warnings';
    }
  }
];

export const CollectionLogs: React.FC = () => {
  const request = usePricingRecords();
  const [filterSite, setFilterSite] = useState<SiteFilter>('all');
  const [filterStatus, setFilterStatus] = useState<StatusFilter>('all');
  const [filterDateFrom, setFilterDateFrom] = useState<string>('');
  const [filterDateTo, setFilterDateTo] = useState<string>('');
  
  const sortedRecords = useMemo(() => [...request.data].sort(
    (left, right) => Date.parse(right.capturedAt) - Date.parse(left.capturedAt)
  ), [request.data]);
  
  const filteredRecords = useMemo(() => sortedRecords.filter(record => {
    const matchesSite = filterSite === 'all' || record.site === filterSite;
    const matchesStatus = filterStatus === 'all'
      || (filterStatus === 'valid' && isValid(record))
      || (filterStatus === 'warning' && !isValid(record));
    
    // Date filter: compare India-time calendar days. Sheet timestamps are "YYYY-MM-DD HH:MM:SS"
    // (no "T"), so splitting on "T" kept the time and dropped every capture on the "to" day.
    const recordDate = istDay(record.capturedAt);
    const matchesDateFrom = !filterDateFrom || (recordDate !== null && recordDate >= filterDateFrom);
    const matchesDateTo = !filterDateTo || (recordDate !== null && recordDate <= filterDateTo);
    
    return matchesSite && matchesStatus && matchesDateFrom && matchesDateTo;
  }), [sortedRecords, filterSite, filterStatus, filterDateFrom, filterDateTo]);
  const warningCount = sortedRecords.filter(record =>
    pricingService.validatePricingRecord(record).length > 0
    || availabilityOf(record) === 'unknown'
  ).length;
  const soldOutCount = sortedRecords.filter(record => availabilityOf(record) === 'sold_out').length;
  const availableCount = sortedRecords.filter(record => availabilityOf(record) === 'available').length;
  const unknownCount = sortedRecords.length - soldOutCount - availableCount;

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      {request.error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border/30 bg-semantic-danger-subtle p-4" role="alert">
          <div className="flex items-start gap-2 text-sm text-danger-fg">
            <AlertCircle aria-hidden="true" size={18} />
            <span>Collection records could not be loaded.</span>
          </div>
          <button type="button" onClick={() => void request.retry()} className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-primary focus-visible:outline">
            Retry
          </button>
        </div>
      )}

      <section className="rounded-lg border border-line bg-surface-1 p-4" aria-label="Collection log filters">
        <div className="mb-4 flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold text-ink-primary panel-title">Collection records</h2>
              <p className="mt-1 text-xs text-ink-secondary">{formatNumber(sortedRecords.length)} returned observations.</p>
            </div>
            <div className="flex-shrink-0">
              <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[13px] font-medium text-ink-secondary">OTA channel</span>
            <select
              aria-label="Filter by OTA channel"
              value={filterSite}
              onChange={event => setFilterSite(event.target.value as SiteFilter)}
              className="h-10 w-full rounded-md border border-line-control bg-surface-1 px-3 text-sm text-ink-primary focus-visible:outline"
            >
              <option value="all">All channels</option>
              <option value="housr">Housr</option>
              <option value="makemytrip">MakeMyTrip</option>
              <option value="goibibo">Goibibo</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[13px] font-medium text-ink-secondary">Record status</span>
            <select
              aria-label="Filter by record status"
              value={filterStatus}
              onChange={event => setFilterStatus(event.target.value as StatusFilter)}
              className="h-10 w-full rounded-md border border-line-control bg-surface-1 px-3 text-sm text-ink-primary focus-visible:outline"
            >
              <option value="all">All records</option>
              <option value="valid">Valid</option>
              <option value="warning">Warnings or unknown status</option>
            </select>
          </label>

          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-[13px] font-medium text-ink-secondary">
              <Calendar aria-hidden="true" size={14} />
              From date
            </span>
            <input
              type="date"
              aria-label="Filter from date"
              value={filterDateFrom}
              onChange={event => setFilterDateFrom(event.target.value)}
              className="h-10 w-full rounded-md border border-line-control bg-surface-1 px-3 text-sm text-ink-primary focus-visible:outline"
            />
          </label>

          <label className="block">
            <span className="mb-1 flex items-center gap-1 text-[13px] font-medium text-ink-secondary">
              <Calendar aria-hidden="true" size={14} />
              To date
            </span>
            <input
              type="date"
              aria-label="Filter to date"
              value={filterDateTo}
              onChange={event => setFilterDateTo(event.target.value)}
              className="h-10 w-full rounded-md border border-line-control bg-surface-1 px-3 text-sm text-ink-primary focus-visible:outline"
            />
          </label>
        </div>
      </section>

      <section aria-label="Collection status totals">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[
            { label: 'Returned observations', value: sortedRecords.length },
            { label: 'Valid records', value: sortedRecords.filter(isValid).length },
            { label: 'Warnings / unknown', value: warningCount },
            { label: 'Sold-out observations', value: soldOutCount }
          ].map(item => (
            <article key={item.label} className="rounded-lg border border-line bg-surface-1 p-4">
              <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
              <p className="mt-3 text-[13px] text-ink-secondary">{item.label}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-ink-primary">{formatNumber(item.value)}</p>
              {item.label === 'Returned observations' && (
                <p className="mt-1 text-xs text-ink-muted" title="Availability totals use the same returned observations.">
                  Availability: {formatNumber(availableCount)} available · {formatNumber(soldOutCount)} sold out · {formatNumber(unknownCount)} unknown.
                </p>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-line bg-surface-1" aria-label="Collection log table">
        <div className="flex flex-col gap-2 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="flex-1 min-w-0 text-sm font-semibold text-ink-primary panel-title">Captured observations</h2>
          <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
            <DownloadButton
              rowCount={filteredRecords.length}
              title="Every field of the rows matching the filters above"
              onDownload={() => downloadCsv(
                csvFileName(
                  'collection-logs',
                  filterSite !== 'all' && filterSite,
                  filterStatus !== 'all' && filterStatus,
                  filterDateFrom && `from-${filterDateFrom}`,
                  filterDateTo && `to-${filterDateTo}`
                ),
                EXPORT_COLUMNS,
                filteredRecords
              )}
            />
            <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
          </div>
        </div>
        {request.loading ? (
          <p className="p-6 text-sm text-ink-secondary" aria-busy="true">Loading collection records…</p>
        ) : filteredRecords.length === 0 ? (
          <div className="p-8 text-center">
            <FileText aria-hidden="true" size={32} className="mx-auto text-ink-muted" />
            <p className="mt-3 text-sm text-ink-secondary">No records match these filters.</p>
          </div>
        ) : (
          <div className="max-w-full overflow-x-auto focus-visible:outline" tabIndex={0} aria-label="Captured observations table">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Pricing records returned by the collection endpoint</caption>
              <thead className="sticky top-0 z-10 border-b border-line bg-surface-header">
                <tr>
                  {['Captured', 'Property', 'City', 'OTA', 'Final price', 'Availability', 'Data checks'].map(label => (
                    <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 text-left text-[13px] font-semibold text-ink-secondary">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredRecords.map((record, index) => {
                  const warnings = pricingService.validatePricingRecord(record);
                  const availability = availabilityOf(record);
                  return (
                    <tr key={`${record.property}|${record.site}|${record.capturedAt}|${index}`}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-ink-secondary">{formatTimestamp(record.capturedAt)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-ink-primary">{record.property || 'No data'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-secondary">{record.city || 'No data'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-secondary">{otaLabels[record.site]}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-ink-primary">{formatINR(record.final)}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${
                          availability === 'available' ? 'bg-semantic-success-subtle text-success-fg'
                            : availability === 'sold_out' ? 'bg-semantic-danger-subtle text-danger-fg'
                              : 'bg-surface-hover text-ink-secondary'
                        }`}>
                          {availability === 'available' ? <CheckCircle aria-hidden="true" size={13} /> : <AlertCircle aria-hidden="true" size={13} />}
                          {availability === 'available' ? 'Available' : availability === 'sold_out' ? 'Sold out' : 'Unknown'}
                        </span>
                      </td>
                      <td className="min-w-48 px-4 py-3 text-xs text-ink-secondary">
                        {warnings.length > 0
                          ? warnings.join('; ')
                          : availability === 'unknown' ? 'Availability is unknown.' : 'No warnings'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
