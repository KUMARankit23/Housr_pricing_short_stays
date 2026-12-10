import React from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Label } from 'recharts';
import { formatCheckinDate, formatINRExact } from '../../lib/format';
import { DataStateBadge } from '../ui/DataStateBadge';
import type { DataState } from '../../hooks/usePricingRecords';
import { isPlotPoint } from '../../lib/chartPoint';

interface TrendData {
  checkin: string;
  housr: number | null;
  makemytrip: number | null;
  goibibo: number | null;
}

interface TrendChartProps {
  data: TrendData[];
  observations: Record<'housr' | 'makemytrip' | 'goibibo', number>;
  title?: string;
  property?: string;
  dataState: DataState;
  updatedAt?: string | null;
}

interface MarkerProps {
  cx?: number | null;
  cy?: number | null;
  stroke?: string;
}

export function CircleMarker(point: MarkerProps) {
  if (!isPlotPoint(point)) return null;
  const { cx, cy, stroke } = point;
  return <circle cx={cx} cy={cy} r={3.5} fill="var(--color-housr-series)" stroke={stroke} />;
}

export function SquareMarker(point: MarkerProps) {
  if (!isPlotPoint(point)) return null;
  const { cx, cy, stroke } = point;
  return <rect x={cx - 3.5} y={cy - 3.5} width={7} height={7} fill="var(--color-mmt-series)" stroke={stroke} />;
}

export function DiamondMarker(point: MarkerProps) {
  if (!isPlotPoint(point)) return null;
  const { cx, cy, stroke } = point;
  return <path d={`M ${cx} ${cy - 4.5} L ${cx + 4.5} ${cy} L ${cx} ${cy + 4.5} L ${cx - 4.5} ${cy} Z`} fill="var(--color-goibibo-series)" stroke={stroke} />;
}

export const TrendChart: React.FC<TrendChartProps> = ({
  data,
  observations,
  title = 'Price Trends',
  property,
  dataState,
  updatedAt
}) => {
  const visibleSeries = {
    housr: observations.housr >= 2,
    makemytrip: observations.makemytrip >= 2,
    goibibo: observations.goibibo >= 2
  };
  const hasTrend = Object.values(visibleSeries).some(Boolean);

  return (
    <section
      className="rounded-lg border border-line bg-surface-1 p-5"
      aria-labelledby="trend-chart-heading"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="trend-chart-heading" className="text-lg font-semibold text-ink-primary panel-title">{title}</h2>
          {property && <p className="mt-1 text-sm text-ink-secondary">{property}</p>}
        </div>
        <DataStateBadge state={dataState} updatedAt={updatedAt} compact />
      </div>
      {!hasTrend ? (
        <p className="py-12 text-center text-sm text-ink-muted">Insufficient historical data</p>
      ) : (
        <>
          <p className="sr-only">
            Price trends by check-in date. Circle is Housr, square is MakeMyTrip,
            and diamond is Goibibo. Missing observations remain gaps.
          </p>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={data} accessibilityLayer>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis
                dataKey="checkin"
                stroke="var(--color-border)"
                tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
                tickFormatter={formatCheckinDate}
              >
                <Label value="Check-in date" position="insideBottom" offset={-2} fill="var(--color-text-secondary)" />
              </XAxis>
              <YAxis stroke="var(--color-border)" tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}>
                <Label value="INR (₹)" angle={-90} position="insideLeft" fill="var(--color-text-secondary)" />
              </YAxis>
              <Tooltip
                labelFormatter={value => formatCheckinDate(String(value))}
                formatter={(value) => formatINRExact(typeof value === 'number' ? value : null)}
                contentStyle={{
                  backgroundColor: 'var(--color-panel)',
                  border: '1px solid var(--color-border)',
                  color: 'var(--color-text-primary)'
                }}
              />
              <Legend wrapperStyle={{ color: 'var(--color-text-secondary)' }} />
              {visibleSeries.housr && (
                <Line connectNulls={false} type="linear" dataKey="housr" stroke="var(--color-housr-series)" name="Housr" strokeWidth={2} dot={<CircleMarker />} activeDot={{ r: 5 }} />
              )}
              {visibleSeries.makemytrip && (
                <Line connectNulls={false} type="linear" dataKey="makemytrip" stroke="var(--color-mmt-series)" name="MakeMyTrip" strokeWidth={2} dot={<SquareMarker />} activeDot={{ r: 5 }} />
              )}
              {visibleSeries.goibibo && (
                <Line connectNulls={false} type="linear" dataKey="goibibo" stroke="var(--color-goibibo-series)" name="Goibibo" strokeWidth={2} dot={<DiamondMarker />} activeDot={{ r: 5 }} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </>
      )}
    </section>
  );
};
