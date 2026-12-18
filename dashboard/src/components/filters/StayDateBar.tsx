import { useMemo } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, History, MoonStar, Sparkles } from 'lucide-react';
import { useStayDate } from '../../hooks/stayDateContext';
import { addDays, availableStayDays, checkinDay, formatDay, formatShortDay, formatStayNight, relativeDayLabel } from '../../lib/stayDate';

interface StayDateBarProps {
  records: Array<{ checkin: string }>;
  loading?: boolean;
  /** Always show the date-range view (history pages) without changing the shared mode. */
  forceRange?: boolean;
  /** Always one night: no "Many nights" switch (the simple tabs). */
  nightOnly?: boolean;
  /** 'day' for things saved per day rather than per stay night (guest stars). */
  kind?: 'night' | 'day';
  /** What the counts are about, e.g. "price" → "12 prices saved". */
  noun?: string;
}

const STRIP_DAYS = 14;

/**
 * Global stay-date selector. One-night stays: check-in D, check-out D+1.
 * Defaults to tonight (IST); arrows step a night; "Date range" shows history.
 */
export function StayDateBar({ records, loading, forceRange = false, nightOnly = false, kind = 'night', noun = 'price' }: StayDateBarProps) {
  const stay = useStayDate();
  const mode = forceRange ? 'range' : nightOnly ? 'night' : stay.mode;
  const unit = kind === 'day' ? 'day' : 'night';
  const label = mode === 'night'
    ? (kind === 'day' ? formatDay(stay.night) : stay.label)
    : `${formatShortDay(stay.from)} – ${formatShortDay(stay.to)}`;
  const days = useMemo(() => availableStayDays(records), [records]);
  const daySet = useMemo(() => new Set(days), [days]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const record of records) {
      const day = checkinDay(record.checkin);
      if (day) map.set(day, (map.get(day) ?? 0) + 1);
    }
    return map;
  }, [records]);

  const selectedCount = mode === 'night'
    ? counts.get(stay.night) ?? 0
    : days.filter(day => day >= stay.from && day <= stay.to).reduce((sum, day) => sum + (counts.get(day) ?? 0), 0);
  const latest = days[days.length - 1];
  const relative = mode === 'night' ? relativeDayLabel(stay.night, stay.today) : '';

  // Strip of recent nights ending at max(today, selected night)
  const stripEnd = mode === 'night' && stay.night > stay.today ? stay.night : stay.today;
  const strip = Array.from({ length: STRIP_DAYS }, (_, index) => addDays(stripEnd, index - STRIP_DAYS + 1));

  return (
    <section
      aria-label={kind === 'day' ? 'Day' : 'Stay date'}
      className="stay-bar rise rounded-lg border border-line bg-surface-1 shadow-sm"
    >
      <div className="brand-bar rounded-b-none" aria-hidden="true" />
      <div className="stay-bar-head flex flex-col gap-4 p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="stay-bar-icon grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--brand-blush)] text-[var(--brand-coral)]">
            {mode === 'night' ? <MoonStar aria-hidden="true" size={22} /> : <History aria-hidden="true" size={22} />}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
              {mode === 'night' ? `Pick a ${unit}` : 'Nights from … to …'}
              {relative && (
                <span className="ml-2 rounded-full bg-[var(--brand-coral)] px-2 py-0.5 text-[10px] font-bold tracking-wider text-white">
                  {relative}
                </span>
              )}
            </p>
            <p className="stay-bar-date truncate text-lg font-bold text-ink-primary sm:text-xl" aria-live="polite">
              {label}
            </p>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {loading
                ? 'Loading…'
                : selectedCount > 0
                  ? `${selectedCount} ${noun}${selectedCount === 1 ? '' : 's'} saved for ${mode === 'night' ? `this ${unit}` : 'these nights'}`
                  : `Nothing saved for ${mode === 'night' ? `this ${unit}` : 'these nights'} yet`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!forceRange && !nightOnly && <div className="flex items-center rounded-full border border-line bg-surface-1 p-1" role="group" aria-label="View mode">
            <button type="button" className="chip border-0" aria-pressed={mode === 'night'} onClick={() => stay.setMode('night')}>
              <MoonStar aria-hidden="true" size={14} /> One night
            </button>
            <button type="button" className="chip border-0" aria-pressed={mode === 'range'} onClick={() => stay.setMode('range')}>
              <CalendarDays aria-hidden="true" size={14} /> Many nights
            </button>
          </div>}

          {mode === 'night' ? (
            <div className="flex items-center gap-1">
              <button type="button" className="icon-btn border border-line" onClick={() => stay.shiftNight(-1)} aria-label={`${unit === 'day' ? 'Day' : 'Night'} before`} title={`${unit === 'day' ? 'Day' : 'Night'} before`}>
                <ChevronLeft aria-hidden="true" size={18} />
              </button>
              <label className="sr-only" htmlFor="stay-night">{unit === 'day' ? 'Day' : 'Check-in date'}</label>
              <input
                id="stay-night"
                type="date"
                className="input h-9 w-[150px] rounded-full"
                value={stay.night}
                onChange={event => stay.setNight(event.target.value)}
              />
              <button type="button" className="icon-btn border border-line" onClick={() => stay.shiftNight(1)} aria-label={`${unit === 'day' ? 'Day' : 'Night'} after`} title={`${unit === 'day' ? 'Day' : 'Night'} after`}>
                <ChevronRight aria-hidden="true" size={18} />
              </button>
              {!stay.isTonight && (
                <button type="button" className="btn btn-primary btn-sm" onClick={stay.goTonight}>
                  {unit === 'day' ? 'Today' : 'Tonight'}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="stay-from">From check-in</label>
              <input id="stay-from" type="date" className="input h-9 w-[150px] rounded-full" value={stay.from}
                onChange={event => stay.setRange(event.target.value, stay.to, forceRange)} />
              <span className="text-xs text-ink-muted">to</span>
              <label className="sr-only" htmlFor="stay-to">To check-in</label>
              <input id="stay-to" type="date" className="input h-9 w-[150px] rounded-full" value={stay.to}
                onChange={event => stay.setRange(stay.from, event.target.value, forceRange)} />
              {[7, 14, 30].map(span => (
                <button key={span} type="button" className="chip"
                  aria-pressed={stay.to === stay.today && stay.from === addDays(stay.today, -(span - 1))}
                  onClick={() => stay.setRange(addDays(stay.today, -(span - 1)), stay.today, forceRange)}>
                  {span} days
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {mode === 'night' && (
        <div className="stay-bar-strip flex items-center gap-3 border-t border-line px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1" role="list" aria-label={unit === 'day' ? 'Recent days' : 'Recent nights'}>
            {strip.map(day => {
              const has = daySet.has(day);
              const selected = day === stay.night;
              return (
                <div key={day} role="listitem" className="shrink-0">
                  <button
                    type="button"
                    onClick={() => stay.setNight(day)}
                    title={`${unit === 'day' ? formatDay(day) : formatStayNight(day)} · ${has ? `${counts.get(day)} ${noun}s saved` : 'nothing saved'}`}
                    aria-current={selected ? 'date' : undefined}
                    className={`group flex min-w-[58px] flex-col items-center rounded-xl border px-2 py-1.5 text-center transition-all duration-150 hover:-translate-y-0.5 ${
                      selected
                        ? 'border-transparent bg-[var(--action-bg)] text-white shadow-md'
                        : 'border-line bg-surface-1 text-ink-secondary hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{formatDay(day).split(' ')[0].replace(/[^\p{L}]/gu, '')}</span>
                    <span className="text-sm font-bold tabular-nums">{Number(day.slice(8))}</span>
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 h-1.5 w-1.5 rounded-full ${has ? (selected ? 'bg-white' : 'bg-[var(--brand-teal)]') : 'bg-transparent'}`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
          {latest && selectedCount === 0 && !loading && (
            <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => stay.setNight(latest)}>
              <Sparkles aria-hidden="true" size={14} /> Newest: {formatShortDay(latest)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

interface NoStayDataProps {
  records: Array<{ checkin: string }>;
  what?: string;
}

/** Empty state for a night/range with no captures, with a jump to the latest night that has data. */
export function NoStayData({ records, what = 'prices' }: NoStayDataProps) {
  const stay = useStayDate();
  const allDays = availableStayDays(records);
  const latest = allDays[allDays.length - 1];
  return (
    <div className="state rounded-lg border border-dashed border-line bg-surface-1">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--brand-lilac)] text-[var(--brand-purple)]">
        <MoonStar aria-hidden="true" size={26} />
      </div>
      <p className="state-title">No {what} saved for {stay.label}</p>
      <p className="max-w-md text-sm">
        {stay.isTonight
          ? 'Tonight’s prices show up here as soon as they are checked.'
          : 'Pick another night above.'}
      </p>
      {latest && (
        <button type="button" className="btn btn-primary" onClick={() => stay.setNight(latest)}>
          Show the newest night with prices · {formatStayNight(latest)}
        </button>
      )}
    </div>
  );
}
