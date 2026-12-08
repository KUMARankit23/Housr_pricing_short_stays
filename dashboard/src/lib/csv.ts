// CSV export used by every "Download CSV" button.
// - UTF-8 with BOM so Excel shows "₹" and Indian names correctly
// - numbers stay plain numbers (no ₹, no thousands separators)
// - cells that start with = + - @ (or tab/CR) are prefixed with ' so Excel never runs them as formulas
// - dates are written as YYYY-MM-DD HH:MM in India time

export type CsvValue = string | number | boolean | null | undefined | Date;

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => CsvValue;
}

const IST_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hour12: false
});

/** "2026-12-08 13:56" in India time. */
export function istDateTime(value: Date | string | number | null | undefined): string {
  if (value == null || value === '') return '';
  const d = value instanceof Date ? value : new Date(typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value) ? value.replace(' ', 'T') + '+05:30' : value);
  if (Number.isNaN(d.getTime())) return String(value);
  const parts = Object.fromEntries(IST_FMT.formatToParts(d).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`;
}

/** One CSV cell, escaped and protected against formula injection. */
export function csvCell(value: CsvValue): string {
  if (value == null) return '';
  if (value instanceof Date) return istDateTime(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv<T>(columns: CsvColumn<T>[], rows: T[]): string {
  const lines = [columns.map(c => csvCell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map(c => csvCell(c.value(row))).join(','));
  return lines.join('\r\n');
}

/** Safe, descriptive file name: housr-<what>_<parts…>.csv */
export function csvFileName(what: string, ...parts: Array<string | null | undefined | false>): string {
  const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return ['housr-' + slug(what), ...parts.filter(Boolean).map(p => slug(String(p)))].filter(Boolean).join('_') + '.csv';
}

/** Build the CSV and start the browser download. Returns the number of data rows. */
export function downloadCsv<T>(fileName: string, columns: CsvColumn<T>[], rows: T[]): number {
  const blob = new Blob(['﻿' + toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return rows.length;
}
