import type { DataState } from '../../hooks/usePricingRecords';
import { formatTimestamp } from '../../lib/format';

const labels: Record<DataState, string> = {
  LIVE: 'LIVE GOOGLE SHEETS DATA',
  DEMO: 'DEMO DATA',
  INCOMPLETE: 'INCOMPLETE DATA',
  UNAVAILABLE: 'UNAVAILABLE DATA'
};

const colorClasses: Record<DataState, string> = {
  LIVE: 'border-success-border/30 bg-semantic-success-subtle text-success-fg',
  DEMO: 'border-warning-border/30 bg-semantic-warning-subtle text-warning-fg',
  INCOMPLETE: 'border-warning-border/30 bg-semantic-warning-subtle text-warning-fg',
  UNAVAILABLE: 'border-danger-border/30 bg-semantic-danger-subtle text-danger-fg'
};

interface DataStateBadgeProps {
  state: DataState;
  updatedAt?: string | null;
  compact?: boolean;
}

export function DataStateBadge({ state, updatedAt }: DataStateBadgeProps) {
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      <span
        className={`inline-flex min-h-6 items-center rounded-full border px-2 py-1 text-xs font-semibold tracking-wide ${colorClasses[state]}`}
        aria-label={`Data state: ${labels[state]}`}
      >
        {labels[state]}
      </span>
      {updatedAt && (
        <span className="text-xs text-ink-muted">
          Updated {formatTimestamp(updatedAt)}
        </span>
      )}
    </span>
  );
}
