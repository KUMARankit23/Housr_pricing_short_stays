import React from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Label } from 'recharts';
import { formatINRExact } from '../../lib/format';
import { DataStateBadge } from '../ui/DataStateBadge';
import type { DataState } from '../../hooks/usePricingRecords';

interface ChartData {
  property: string;
  housr: number | null;
  makemytrip: number | null;
  goibibo: number | null;
}

interface PriceComparisonChartProps {
  data: ChartData[];
  title?: string;
  dataState: DataState;
  updatedAt?: string | null;
  onOpenDetails?: () => void;
}

export const PriceComparisonChart: React.FC<PriceComparisonChartProps> = ({
  data,
  title = 'OTA Price Comparison',
  dataState,
  updatedAt,
  onOpenDetails
}) => {
  return (
    <section
      className="rounded-lg border border-line bg-surface-1 p-5"
      aria-labelledby="ota-comparison-heading"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <h2 id="ota-comparison-heading" className="text-lg font-semibold text-ink-primary panel-title">{title}</h2>
        <div className="flex items-center gap-3">
          <DataStateBadge state={dataState} updatedAt={updatedAt} compact />
          {onOpenDetails && (
            <button
              type="button"
              onClick={onOpenDetails}
              aria-haspopup="dialog"
              className="rounded-md px-2 py-1 text-xs font-medium text-brand-text hover:bg-surface-selected focus-visible:outline"
            >
              View data
            </button>
          )}
        </div>
      </div>
      {data.length === 0 ? (
        <p className="py-12 text-center text-sm text-ink-muted">No data</p>
      ) : (
        <>
          <p className="sr-only">
            Grouped comparison of observed final prices for Housr, MakeMyTrip and Goibibo.
            Missing prices are omitted from their series.
          </p>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data} accessibilityLayer>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="property" stroke="var(--color-border)" tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} />
              <YAxis stroke="var(--color-border)" tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}>
                <Label value="INR (₹)" angle={-90} position="insideLeft" fill="var(--color-text-secondary)" />
              </YAxis>
              <Tooltip
                formatter={(value) => formatINRExact(typeof value === 'number' ? value : null)}
                contentStyle={{
                  backgroundColor: 'var(--color-panel)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-primary)'
                }}
              />
              <Legend wrapperStyle={{ color: 'var(--color-text-secondary)' }} />
              <Bar dataKey="housr" fill="var(--color-housr-series)" name="Housr" />
              <Bar dataKey="makemytrip" fill="var(--color-mmt-series)" name="MakeMyTrip" />
              <Bar dataKey="goibibo" fill="var(--color-goibibo-series)" name="Goibibo" />
            </BarChart>
          </ResponsiveContainer>
        </>
      )}
    </section>
  );
};
