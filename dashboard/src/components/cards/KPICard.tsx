import React from 'react';
import { LucideIcon } from 'lucide-react';
import { DataStateBadge } from '../ui/DataStateBadge';
import type { DataState } from '../../hooks/usePricingRecords';

interface KPICardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  onClick: () => void;
  dataState: DataState;
  updatedAt?: string | null;
  context?: string;
  formula?: string;
  trend?: { value: number; isPositive: boolean };
  color?: 'blue' | 'green' | 'red' | 'yellow';
}

const colorMap = {
  blue: 'bg-surface-selected text-brand-text',
  green: 'bg-semantic-success-subtle text-success-fg',
  red: 'bg-semantic-danger-subtle text-danger-fg',
  yellow: 'bg-semantic-warning-subtle text-warning-fg'
};

export const KPICard: React.FC<KPICardProps> = ({ 
  title, 
  value, 
  icon: Icon, 
  onClick,
  dataState,
  updatedAt,
  context,
  formula,
  trend, 
  color = 'blue' 
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={`${title}: ${value}. Open details`}
      className="w-full rounded-lg border border-line bg-surface-1 p-5 text-left transition-colors hover:border-brand hover:bg-surface-hover focus-visible:outline"
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-ink-secondary">{title}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-ink-primary" aria-live="polite">
            {value}
          </p>
          {trend && (
            <p className={`text-xs mt-2 ${trend.isPositive ? 'text-success-fg' : 'text-danger-fg'}`}>
              {trend.isPositive ? '↑' : '↓'} {Math.abs(trend.value)}% from last period
            </p>
          )}
        </div>
        <div className={`${colorMap[color]} rounded-lg p-3`}>
          <Icon aria-hidden="true" size={22} />
        </div>
      </div>
      {context && (
        <p className="mt-3 text-xs leading-5 text-ink-secondary" title={formula}>
          {context}
        </p>
      )}
      {formula && (
        <p className="sr-only">{`Formula: ${formula}`}</p>
      )}
      <div className="mt-3">
        <DataStateBadge state={dataState} updatedAt={updatedAt} compact />
      </div>
      <span className="mt-3 block text-xs font-medium text-brand-text">View details</span>
    </button>
  );
};
