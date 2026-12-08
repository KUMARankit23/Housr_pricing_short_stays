import { describe, expect, it } from 'vitest';
import {
  addDays, availableStayDays, checkinDay, diffDays, formatDay, formatShortDay, formatStayNight,
  isYmd, relativeDayLabel, todayIST
} from '../stayDate';

describe('todayIST', () => {
  it('rolls over at midnight India time, not at the browser or UTC midnight', () => {
    // The test runner is in America/Los_Angeles (see vitest.config.ts).
    expect(todayIST(new Date('2026-12-07T18:29:59.999Z'))).toBe('2026-12-07'); // 23:59:59 IST
    expect(todayIST(new Date('2026-12-07T18:30:00.000Z'))).toBe('2026-12-08'); // 00:00 IST
    expect(todayIST(new Date('2026-12-08T08:00:00.000Z'))).toBe('2026-12-08'); // UTC and IST agree
  });

  it('handles year and leap-day boundaries', () => {
    expect(todayIST(new Date('2026-12-31T18:30:00.000Z'))).toBe('2027-01-01');
    expect(todayIST(new Date('2028-02-28T18:30:00.000Z'))).toBe('2028-02-29');
  });

  it('defaults to the current clock', () => {
    expect(isYmd(todayIST())).toBe(true);
  });
});

describe('calendar arithmetic', () => {
  it('adds days across months, years and leap years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-12-08', -13)).toBe('2026-11-25');
    expect(addDays('2026-12-08', 0)).toBe('2026-12-08');
  });

  it('diffDays is signed and DST-proof', () => {
    expect(diffDays('2026-12-01', '2026-12-08')).toBe(7);
    expect(diffDays('2026-12-08', '2026-12-01')).toBe(-7);
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2); // US DST change in the runner zone
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
  });

  it('isYmd accepts only YYYY-MM-DD strings', () => {
    expect(isYmd('2026-12-08')).toBe(true);
    expect(isYmd('2026-12-8')).toBe(false);
    expect(isYmd('2026-12-08T00:00')).toBe(false);
    expect(isYmd('')).toBe(false);
    expect(isYmd(null)).toBe(false);
    expect(isYmd(undefined)).toBe(false);
  });
});

describe('formatting', () => {
  it('formats one-night stays with check-out on the next day', () => {
    expect(formatShortDay('2026-12-08')).toBe('8 Dec');
    expect(formatDay('2026-12-08')).toMatch(/^Tue,? 8 Dec$/);
    expect(formatStayNight('2026-12-31')).toMatch(/^Thu,? 31 Dec → Fri,? 1 Jan$/);
  });

  it('labels tonight / tomorrow / last night relative to today', () => {
    expect(relativeDayLabel('2026-12-08', '2026-12-08')).toBe('Tonight');
    expect(relativeDayLabel('2026-12-09', '2026-12-08')).toBe('Tomorrow');
    expect(relativeDayLabel('2026-12-07', '2026-12-08')).toBe('Last night');
    expect(relativeDayLabel('2026-12-01', '2026-12-08')).toBe('');
  });
});

describe('check-in normalisation', () => {
  it('keeps the calendar day of plain and ISO values', () => {
    expect(checkinDay('2026-12-08')).toBe('2026-12-08');
    expect(checkinDay(' 2026-12-08 ')).toBe('2026-12-08');
    expect(checkinDay('2026-12-08T00:00:00.000Z')).toBe('2026-12-08');
    expect(checkinDay('8 Dec 2026')).toBeNull();
    expect(checkinDay('')).toBeNull();
    expect(checkinDay(null)).toBeNull();
    expect(checkinDay(undefined)).toBeNull();
  });

  it('lists unique stay days ascending and skips bad values', () => {
    expect(availableStayDays([
      { checkin: '2026-12-08' }, { checkin: '2026-12-01' }, { checkin: '2026-12-08T00:00:00Z' }, { checkin: 'bad' }
    ])).toEqual(['2026-12-01', '2026-12-08']);
    expect(availableStayDays([])).toEqual([]);
  });
});
