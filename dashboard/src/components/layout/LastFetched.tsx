import { useEffect, useMemo, useState } from 'react';
import { usePricingRecords } from '../../hooks/usePricingRecords';
import { useCompSets } from '../../hooks/useCompSets';
import { captureMs } from '../../lib/compAnalytics';
import { fmtRelative } from '../../lib/format';

const STALE_MS = 3 * 3600_000;
const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata'
});
const clock = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });

/** The newest saved price (ours or a competitor's) as epoch ms, or null. */
export function newestCapture(times: string[]): number | null {
  let best: number | null = null;
  for (const t of times) {
    const ms = captureMs(t);
    if (ms != null && (best == null || ms > best)) best = ms;
  }
  return best;
}

/**
 * Header pill on every page: "Last fetched 11 Dec 2026, 1:05 pm · 5 minutes ago".
 * The time is the newest price the collector saved; the page itself checks for new prices every minute.
 * Green dot = fetched in the last 3 hours, amber = older.
 */
export const LastFetched: React.FC = () => {
  const { data: records, updatedAt, loading } = usePricingRecords();
  const { prices } = useCompSets();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => tick(n => n + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const last = useMemo(
    () => newestCapture([...records.map(r => r.capturedAt), ...prices.map(p => p.capturedAt)]),
    [records, prices]
  );

  if (last == null) {
    return (
      <span className="header-pill last-fetched" role="status">
        <span aria-hidden="true" className="live-dot live-dot-off" />
        {loading ? 'Loading…' : 'Not fetched yet'}
      </span>
    );
  }
  const stale = Date.now() - last > STALE_MS;
  const checked = updatedAt ? ` The page last checked for new prices at ${clock.format(new Date(updatedAt))}.` : '';
  return (
    <span
      className="header-pill last-fetched"
      role="status"
      title={`The newest price saved by the price collector.${checked} New prices load by themselves every minute.`}
    >
      <span aria-hidden="true" className={`live-dot ${stale ? 'live-dot-stale' : ''}`} />
      <span className="last-fetched-label">Last fetched</span>
      <span className="last-fetched-when">{when.format(new Date(last))}</span>
      <span className="last-fetched-ago">· {fmtRelative(new Date(last))}</span>
    </span>
  );
};
