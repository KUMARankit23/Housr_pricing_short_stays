import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fmtCompactINR, fmtDate, fmtDateTime, fmtINR, fmtInt, fmtPct, fmtRelative,
  formatCaptureDate, formatCheckinDate, formatINR, formatINRExact, formatNumber, formatPercent, formatTimestamp
} from '../format';

afterEach(() => vi.useRealTimers());

describe('numbers', () => {
  it('uses Indian digit grouping', () => {
    expect(fmtInt(1234567)).toBe('12,34,567');
    expect(fmtINR(1234567)).toBe('₹12,34,567');
    // Whole rupees by default (easier to read); paise only when asked for.
    expect(fmtINR(1155.5)).toBe('₹1,156');
    expect(fmtINR(3148.96)).toBe('₹3,149');
    expect(fmtINR(1155.5, 1)).toBe('₹1,155.5');
    expect(fmtINR(99, 2)).toBe('₹99.00');
    expect(fmtCompactINR(123456)).toBe('₹1.2L');
    expect(fmtCompactINR(34_000_000)).toBe('₹3.4Cr');
    expect(fmtPct(0.052)).toBe('5.2%');
    expect(fmtPct(0.33333, 0)).toBe('33%');
  });

  it.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY])('is null-safe for %s', value => {
    expect(fmtInt(value as number | null | undefined)).toBe('No data');
    expect(fmtINR(value as number | null | undefined)).toBe('No data');
    expect(fmtCompactINR(value as number | null | undefined)).toBe('No data');
    expect(fmtPct(value as number | null | undefined)).toBe('No data');
  });

  it('keeps zero as a real value', () => {
    expect(fmtInt(0)).toBe('0');
    expect(fmtINR(0)).toBe('₹0');
  });
});

describe('dates (always India time)', () => {
  it('formats dates and timestamps in IST', () => {
    expect(fmtDate('2026-12-08')).toBe('8 Dec 2026');
    expect(fmtDate(new Date('2026-12-07T18:30:00.000Z'))).toBe('8 Dec 2026');
    expect(fmtDateTime('2026-12-08T08:26:00.000Z')).toBe('8 Dec, 1:56 pm IST');
  });

  it('treats zone-less sheet timestamps ("YYYY-MM-DD HH:MM:SS") as India time, not browser time', () => {
    // Apps Script returns captured_at as a display string in IST. The runner is in Los Angeles.
    expect(fmtDateTime('2026-12-08 13:56:44')).toBe('8 Dec, 1:56 pm IST');
    expect(fmtDate('2026-12-08 00:30:00')).toBe('8 Dec 2026');
  });

  it.each([null, undefined, '', 'not a date'])('returns N/A for %j', value => {
    expect(fmtDate(value as string | null | undefined)).toBe('N/A');
    expect(fmtDateTime(value as string | null | undefined)).toBe('N/A');
  });

  it('formats relative time', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T08:00:00.000Z'));
    expect(fmtRelative('2026-12-07T08:00:00.000Z')).toBe('yesterday');
    expect(fmtRelative('2026-12-08T06:00:00.000Z')).toBe('2 hours ago');
    expect(fmtRelative('2026-12-08T07:55:00.000Z')).toBe('5 minutes ago');
    expect(fmtRelative('2026-12-08T07:59:50.000Z')).toBe('10 seconds ago');
  });

  it('keeps backward-compatible aliases', () => {
    expect(formatINR).toBe(fmtINR);
    expect(formatINRExact).toBe(fmtINR);
    expect(formatNumber).toBe(fmtInt);
    expect(formatPercent).toBe(fmtPct);
    expect(formatTimestamp).toBe(fmtDateTime);
    expect(formatCaptureDate).toBe(fmtDateTime);
    expect(formatCheckinDate).toBe(fmtDate);
  });
});
