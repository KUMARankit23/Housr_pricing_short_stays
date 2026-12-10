import { useRef } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { DataStateBadge } from '../components/ui/DataStateBadge';
import { usePricingRecords } from '../hooks/usePricingRecords';
import { useStayDate } from '../hooks/stayDateContext';
import { StayDateBar, NoStayData } from '../components/filters/StayDateBar';
import {
  availabilityOf,
  derivePricingComparison,
  derivePricingIntelligenceRows,
  type OTA,
  type PricingRuleStatus,
  type PricingSourceRemark
} from '../lib/metrics';
import { formatCaptureDate, formatCheckinDate, formatINR, formatNumber, formatPercent, formatTimestamp } from '../lib/format';
import type { PricingRecord } from '../types/pricing';
import type { PricingIntelligenceRow } from '../lib/metrics';
import { DownloadButton } from '../components/ui/DownloadButton';
import { csvFileName, downloadCsv, istDateTime, type CsvColumn } from '../lib/csv';
import { checkinDay } from '../lib/stayDate';
import { AVAILABILITY_TEXT, OTA_NAMES, stayFilePart } from '../lib/pricingExport';

const otaLabels: Record<OTA, string> = {
  housr: 'Housr website',
  makemytrip: 'MakeMyTrip',
  goibibo: 'Goibibo'
};

function captureTime(value: string | null): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : Number.NEGATIVE_INFINITY;
}

function remarkText(remark: PricingSourceRemark): string {
  const site = otaLabels[remark.site];
  switch (remark.kind) {
    case 'missing_record':
      return `${site}: no observation captured`;
    case 'sold_out':
      return `${site}: sold out${remark.listed ? `; listed ${formatINR(remark.listed)}` : ''}`;
    case 'unknown_availability':
      return `${site}: availability unknown`;
    case 'missing_final':
      return `${site}: final price unavailable`;
    case 'coupon':
      return `${site} coupon ${remark.name}${remark.amount ? ` (${formatINR(remark.amount)})` : ''}`;
    case 'mismatch':
      return `${site}: source flagged a price mismatch`;
  }
}

function statusClass(status: PricingRuleStatus): string {
  if (status === 'Website too high') return 'bg-semantic-warning-subtle text-warning-fg';
  if (status === 'Target met') return 'bg-semantic-success-subtle text-success-fg';
  if (status === 'No competitor rate') return 'bg-semantic-info-subtle text-info-fg';
  return 'bg-surface-hover text-ink-secondary';
}

function captureTitle(checkin: string, capturedAt: string | null): string {
  return `Check-in: ${formatCheckinDate(checkin)} · Captured: ${formatTimestamp(capturedAt)}`;
}

function finalPriceText(record: PricingRecord | undefined): string {
  if (!record) return 'No data';
  const availability = availabilityOf(record);
  if (availability === 'sold_out') return 'Sold out';
  if (availability === 'unknown' && (record.final === null || record.final === undefined)) {
    return 'Availability unknown';
  }
  return formatINR(record.final);
}

const finite = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** Final price as a plain number; blank when sold out (the availability column says why). */
const csvFinal = (record: PricingRecord | undefined) => (record && availabilityOf(record) !== 'sold_out' ? finite(record.final) : null);
const csvAvailability = (record: PricingRecord | undefined) => (record ? AVAILABILITY_TEXT[availabilityOf(record)] : 'Not captured');

function siteColumns(site: 'housr' | 'makemytrip' | 'goibibo'): CsvColumn<PricingIntelligenceRow>[] {
  const name = site === 'housr' ? 'Housr website' : OTA_NAMES[site];
  const columns: CsvColumn<PricingIntelligenceRow>[] = [
    { header: `${name} listed`, value: row => finite(row.records[site]?.listed) },
    { header: `${name} after discount`, value: row => finite(row.records[site]?.afterDiscount) }
  ];
  if (site !== 'housr') columns.push({ header: `${name} extra coupon`, value: row => finite(row.records[site]?.couponAmount) });
  columns.push(
    { header: site === 'housr' ? `${name} taxes` : `${name} taxes and fees`, value: row => finite(row.records[site]?.taxes) },
    { header: `${name} final`, value: row => csvFinal(row.records[site]) },
    { header: `${name} availability`, value: row => csvAvailability(row.records[site]) }
  );
  return columns;
}

const EXPORT_COLUMNS: CsvColumn<PricingIntelligenceRow>[] = [
  { header: 'Captured at (IST)', value: row => istDateTime(row.capturedAt) },
  { header: 'Property', value: row => row.property },
  { header: 'City', value: row => row.city },
  { header: 'Check-in', value: row => checkinDay(row.checkin) ?? row.checkin },
  ...siteColumns('housr'),
  ...siteColumns('makemytrip'),
  ...siteColumns('goibibo'),
  { header: 'Lowest OTA final', value: row => row.lowestCompetitor?.price },
  { header: 'Lowest OTA site', value: row => (row.lowestCompetitor ? OTA_NAMES[row.lowestCompetitor.site] : null) },
  { header: 'Website target', value: row => row.websiteTarget },
  { header: 'Price cut needed', value: row => row.priceCutNeeded },
  { header: 'Website cheaper than OTA by %', value: row => row.websiteCheaperThanOTA },
  { header: 'Status', value: row => row.status },
  { header: 'Remarks', value: row => (row.remarks.length ? row.remarks.map(remarkText).join('; ') : 'No source remarks captured.') }
];

export const PricingIntelligence: React.FC = () => {
  const request = usePricingRecords();
  const stay = useStayDate();
  const tableScroller = useRef<HTMLDivElement>(null);
  const stayRecords = request.data.filter(record => stay.matches(record.checkin));
  const rows = derivePricingIntelligenceRows(derivePricingComparison(stayRecords))
    .sort((left, right) =>
      captureTime(right.capturedAt) - captureTime(left.capturedAt)
      || left.property.localeCompare(right.property)
      || left.city.localeCompare(right.city)
    );
  const scrollTable = (direction: -1 | 1) => {
    const element = tableScroller.current;
    if (!element) return;
    element.scrollBy({ left: direction * Math.max(element.clientWidth * 0.75, 320), behavior: 'smooth' });
  };

  if (request.loading) {
    return (
      <div className="space-y-4 p-4 sm:p-6 lg:p-8" aria-busy="true">
        <DataStateBadge state="UNAVAILABLE" />
        <p className="rounded-lg border border-line bg-surface-1 p-6 text-sm text-ink-secondary">
          Loading pricing observations…
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-content space-y-5 p-4 sm:p-6 lg:p-8">
      <StayDateBar records={request.data} />
      {request.data.length > 0 && stayRecords.length === 0 && <NoStayData records={request.data} />}
      {request.error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border/30 bg-semantic-danger-subtle p-4" role="alert">
          <div className="flex items-center gap-2 text-sm text-danger-fg">
            <AlertCircle aria-hidden="true" size={18} />
            <span>Pricing observations could not be loaded.</span>
          </div>
          <button
            type="button"
            onClick={() => void request.retry()}
            className="rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-primary focus-visible:outline"
          >
            Retry
          </button>
        </div>
      )}

      <section className="rounded-lg border border-line bg-surface-1 p-4 sm:p-5" aria-labelledby="pricing-intelligence-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="pricing-intelligence-heading" className="text-lg font-semibold text-ink-primary panel-title">
              Website pricing against OTA rates
            </h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Each row compares the latest captured Housr, MakeMyTrip, and Goibibo records for the same property and check-in.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} />
            <span className="text-xs text-ink-muted">Auto-refreshes every minute while visible</span>
          </div>
        </div>
        <p
          className="mt-3 rounded-md bg-surface-hover p-3 text-xs leading-5 text-ink-secondary"
          title="Website target = lowest available competitor OTA final × 0.90. Price cut needed = max(0, Housr final − website target). Website cheaper than OTA by = (lowest OTA final − Housr final) ÷ lowest OTA final × 100. A negative percentage means Housr is more expensive."
        >
          Rule: the Housr website final price should be at least 10% below the lowest available competitor final. Target = lowest OTA final × 90%; a negative “cheaper by” value means Housr is more expensive.
        </p>
      </section>

      <section className="overflow-hidden rounded-lg border border-line bg-surface-1" aria-label="Pricing intelligence comparison table">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-ink-primary panel-title">Capture-level comparison</h3>
            <p className="mt-1 text-xs text-ink-secondary">
              {formatNumber(rows.length)} property/check-in comparisons from {formatNumber(request.data.length)} returned pricing observations (up to 10,000 per request). Use the scroll buttons or Shift+mouse wheel to view all columns.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DataStateBadge state={request.dataState} updatedAt={request.updatedAt} compact />
            <DownloadButton
              rowCount={rows.length}
              onDownload={() => downloadCsv(csvFileName('pricing-intelligence', stayFilePart(stay)), EXPORT_COLUMNS, rows)}
            />
            <button
              type="button"
              onClick={() => scrollTable(-1)}
              aria-label="Scroll table left"
              aria-controls="pricing-intelligence-table-scroll"
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-1 px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:bg-surface-hover focus-visible:outline"
            >
              <ChevronLeft aria-hidden="true" size={15} />
              Scroll left
            </button>
            <button
              type="button"
              onClick={() => scrollTable(1)}
              aria-label="Scroll table right"
              aria-controls="pricing-intelligence-table-scroll"
              className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-1 px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:bg-surface-hover focus-visible:outline"
            >
              Scroll right
              <ChevronRight aria-hidden="true" size={15} />
            </button>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="p-6 text-sm text-ink-muted">
            {request.error ? 'Pricing data is unavailable. Retry to load the latest records.' : 'No pricing comparisons are available in the returned records.'}
          </p>
        ) : (
          <div
            id="pricing-intelligence-table-scroll"
            ref={tableScroller}
            className="max-w-full overflow-auto focus-visible:outline"
            tabIndex={0}
            role="region"
            aria-label="Scrollable pricing intelligence table"
          >
            <table className="w-full min-w-[2200px] border-separate border-spacing-0 text-left text-xs sm:text-sm">
              <caption className="sr-only">
                Latest price components by capture date and property, with competitor comparison and the ten-percent pricing rule.
              </caption>
              <thead>
                <tr className="text-center text-xs font-semibold">
                  <th scope="colgroup" colSpan={3} className="sticky top-0 z-30 h-8 border-b border-line bg-surface-header px-3 text-ink-primary">
                    Capture
                  </th>
                  <th
                    scope="colgroup"
                    colSpan={4}
                    className="sticky top-0 z-30 h-8 border-b border-line px-3"
                    style={{ backgroundColor: 'var(--color-housr-series)', color: 'var(--color-canvas)' }}
                  >
                    Housr website (housrstays.com)
                  </th>
                  <th
                    scope="colgroup"
                    colSpan={5}
                    className="sticky top-0 z-30 h-8 border-b border-line px-3"
                    style={{ backgroundColor: 'var(--color-mmt-series)', color: 'var(--color-canvas)' }}
                  >
                    MakeMyTrip
                  </th>
                  <th
                    scope="colgroup"
                    colSpan={5}
                    className="sticky top-0 z-30 h-8 border-b border-line px-3"
                    style={{ backgroundColor: 'var(--color-goibibo-series)', color: 'var(--color-canvas)' }}
                  >
                    Goibibo
                  </th>
                  <th scope="colgroup" colSpan={6} className="sticky top-0 z-30 h-8 border-b border-line bg-surface-header px-3 text-ink-primary">
                    Check against the rule
                  </th>
                </tr>
                <tr className="text-xs text-ink-secondary">
                  {[
                    'Date', 'Property', 'City',
                    'Listed (₹)', 'After discount (₹)', 'Taxes (₹)', 'Final (₹)',
                    'Listed (₹)', 'After discount (₹)', 'Extra coupon (₹)', 'Taxes and fees (₹)', 'Final (₹)',
                    'Listed (₹)', 'After discount (₹)', 'Extra coupon (₹)', 'Taxes and fees (₹)', 'Final (₹)',
                    'Lowest OTA final (₹)', 'Website target (₹)', 'Price cut needed (₹)', 'Website cheaper than OTA by', 'Status', 'Remarks'
                  ].map((column, index) => (
                    <th
                      key={`${column}|${index}`}
                      scope="col"
                      className="sticky top-8 z-20 whitespace-nowrap border-b border-line bg-surface-header px-3 py-2 font-semibold"
                      style={{ backgroundColor: 'var(--color-panel-muted)' }}
                    >
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const housr = row.records.housr;
                  const mmt = row.records.makemytrip;
                  const goibibo = row.records.goibibo;
                  return (
                    <tr key={`${row.property}|${row.city}|${row.checkin}`} className="align-top text-ink-primary hover:bg-surface-hover">
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 tabular-nums" title={captureTitle(row.checkin, row.capturedAt)}>
                        {formatCaptureDate(row.capturedAt)}
                      </td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 font-medium">{row.property || 'No data'}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2">{row.city || 'No data'}</td>

                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(housr?.listed)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(housr?.afterDiscount)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(housr?.taxes)}</td>
                      <td className={`whitespace-nowrap border-b border-line px-3 py-2 text-right font-medium tabular-nums ${availabilityOf(housr) === 'sold_out' ? 'text-danger-fg' : ''}`}>{finalPriceText(housr)}</td>

                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(mmt?.listed)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(mmt?.afterDiscount)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(mmt?.couponAmount)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(mmt?.taxes)}</td>
                      <td className={`whitespace-nowrap border-b border-line px-3 py-2 text-right font-medium tabular-nums ${availabilityOf(mmt) === 'sold_out' ? 'text-danger-fg' : ''}`}>{finalPriceText(mmt)}</td>

                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(goibibo?.listed)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(goibibo?.afterDiscount)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(goibibo?.couponAmount)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(goibibo?.taxes)}</td>
                      <td className={`whitespace-nowrap border-b border-line px-3 py-2 text-right font-medium tabular-nums ${availabilityOf(goibibo) === 'sold_out' ? 'text-danger-fg' : ''}`}>{finalPriceText(goibibo)}</td>

                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">
                        {row.lowestCompetitor
                          ? `${formatINR(row.lowestCompetitor.price)} · ${otaLabels[row.lowestCompetitor.site]}`
                          : 'No data'}
                      </td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatINR(row.websiteTarget)}</td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">
                        {row.priceCutNeeded === null
                          ? 'No data'
                          : row.priceCutNeeded === 0
                            ? 'No cut needed'
                            : formatINR(row.priceCutNeeded)}
                      </td>
                      <td className="whitespace-nowrap border-b border-line px-3 py-2 text-right tabular-nums">{formatPercent(row.websiteCheaperThanOTA === null ? null : row.websiteCheaperThanOTA / 100)}</td>
                      <td className="border-b border-line px-3 py-2">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${statusClass(row.status)}`}>
                          {row.status}
                        </span>
                      </td>
                      <td className="max-w-[480px] min-w-[320px] whitespace-normal border-b border-line px-3 py-2 text-ink-secondary">
                        {row.remarks.length
                          ? row.remarks.map(remarkText).join('; ')
                          : 'No source remarks captured.'}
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


