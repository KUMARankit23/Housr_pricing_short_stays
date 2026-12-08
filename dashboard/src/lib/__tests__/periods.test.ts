import { describe, expect, it } from 'vitest';
import { bucketLabel, bucketStart, bucketsBetween, GRANULARITY_LABEL, istDay, previousPeriod } from '../periods';

describe('istDay', () => {
  it('converts instants to the India calendar day', () => {
    expect(istDay('2026-12-07T18:29:00.000Z')).toBe('2026-12-07');
    expect(istDay('2026-12-07T18:30:00.000Z')).toBe('2026-12-08');
    expect(istDay(Date.UTC(2026, 11, 7, 19))).toBe('2026-12-08');
    expect(istDay(new Date('2026-12-08T00:00:00+05:30'))).toBe('2026-12-08');
    expect(istDay('2026-12-08T10:00:00+05:30')).toBe('2026-12-08');
  });

  it('treats zone-less sheet timestamps as India time already', () => {
    expect(istDay('2026-12-08 00:10:00')).toBe('2026-12-08');
    expect(istDay('2026-12-08 23:59')).toBe('2026-12-08');
    expect(istDay('2026-12-08')).toBe('2026-12-08');
  });

  it('returns null for empty and invalid input', () => {
    expect(istDay(null)).toBeNull();
    expect(istDay(undefined)).toBeNull();
    expect(istDay('')).toBeNull();
    expect(istDay('not a date')).toBeNull();
  });
});

describe('buckets', () => {
  it('starts weeks on Monday, months on the 1st, years on 1 Jan', () => {
    expect(bucketStart('2026-12-07', 'week')).toBe('2026-12-07'); // Monday itself
    expect(bucketStart('2026-12-13', 'week')).toBe('2026-12-07'); // Sunday
    expect(bucketStart('2026-12-08', 'day')).toBe('2026-12-08');
    expect(bucketStart('2026-02-28', 'month')).toBe('2026-02-01');
    expect(bucketStart('2026-02-28', 'year')).toBe('2026-01-01');
  });

  it('labels each granularity', () => {
    expect(bucketLabel('2026-12-08', 'day')).toBe('8 Dec 2026');
    expect(bucketLabel('2026-12-07', 'week')).toBe('Week of 7 Dec 2026');
    expect(bucketLabel('2026-12-01', 'month')).toBe('Dec 2026');
    expect(bucketLabel('2026-01-01', 'year')).toBe('2026');
    expect(GRANULARITY_LABEL).toEqual({ day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' });
  });

  it('enumerates inclusive buckets for each granularity', () => {
    expect(bucketsBetween('2026-12-01', '2026-12-03', 'day')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    expect(bucketsBetween('2026-12-01', '2026-12-20', 'week')).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
    expect(bucketsBetween('2026-11-15', '2027-02-01', 'month')).toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01']);
    expect(bucketsBetween('2025-06-01', '2027-01-01', 'year')).toEqual(['2025-01-01', '2026-01-01', '2027-01-01']);
    expect(bucketsBetween('2026-12-08', '2026-12-01', 'day')).toEqual([]);
  });

  it('caps runaway ranges', () => {
    expect(bucketsBetween('2000-01-01', '2030-01-01', 'day').length).toBe(5000);
  });
});

describe('previousPeriod', () => {
  it('returns the same-length window immediately before', () => {
    expect(previousPeriod('2026-12-08', '2026-12-08')).toEqual({ from: '2026-12-07', to: '2026-12-07' });
    expect(previousPeriod('2026-12-02', '2026-12-08')).toEqual({ from: '2026-11-25', to: '2026-12-01' });
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-01-29', to: '2026-02-28' });
  });
});
