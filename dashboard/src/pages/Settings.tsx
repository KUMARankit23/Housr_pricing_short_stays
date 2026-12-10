import { AlertCircle } from 'lucide-react';
import { DataStateBadge } from '../components/ui/DataStateBadge';
import { useProperties } from '../hooks/usePricingRecords';
import { formatNumber } from '../lib/format';

export const Settings: React.FC = () => {
  const properties = useProperties();

  return (
    <div className="space-y-5 p-4 sm:p-6 lg:p-8">
      <section className="rounded-lg border border-line bg-surface-1 p-5" aria-labelledby="settings-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="settings-heading" className="text-lg font-semibold text-ink-primary panel-title">Configuration status</h2>
            <p className="mt-1 text-sm text-ink-secondary">Read-only status from the existing properties endpoint. No unsupported settings controls are shown.</p>
          </div>
          <DataStateBadge state={properties.dataState} updatedAt={properties.updatedAt} />
        </div>
        {properties.error ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger-border/30 bg-semantic-danger-subtle p-4" role="alert">
            <p className="flex items-center gap-2 text-sm text-danger-fg">
              <AlertCircle aria-hidden="true" size={18} />
              Property configuration could not be loaded.
            </p>
            <button type="button" onClick={() => void properties.retry()} className="rounded-md border border-line px-3 py-2 text-sm text-ink-primary focus-visible:outline">
              Retry
            </button>
          </div>
        ) : properties.loading ? (
          <p className="mt-5 rounded-md border border-line bg-surface-hover p-4 text-sm text-ink-secondary" aria-busy="true">
            Loading configuration status…
          </p>
        ) : (
          <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-md border border-line p-4">
              <dt className="text-sm text-ink-secondary">Properties returned by GET /api/properties</dt>
              <dd className="mt-2 text-2xl font-semibold tabular-nums text-ink-primary">{formatNumber(properties.data.length)}</dd>
            </div>
            <div className="rounded-md border border-line p-4">
              <dt className="text-sm text-ink-secondary">Google Sheets source verification</dt>
              <dd className="mt-2 text-sm font-medium text-ink-primary">
                {properties.dataState === 'UNAVAILABLE'
                  ? 'Unavailable from the current response.'
                  : 'GET /api/properties returned Property_Master rows through the Apps Script SpreadsheetApp source.'}
              </dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
};


