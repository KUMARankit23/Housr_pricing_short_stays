import { describe, expect, it, vi } from 'vitest';
import { csvCell, csvFileName, downloadCsv, istDateTime, toCsv, type CsvColumn } from '../csv';
import { captureDownloads, readCsv } from '../../test/downloads';

describe('csvCell', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"');
    expect(csvCell('l1\r\nl2')).toBe('"l1\r\nl2"');
  });

  it.each([
    ['=SUM(A1:A2)', "'=SUM(A1:A2)"],
    ['+91 98765 43210', "'+91 98765 43210"],
    ['-2+3', "'-2+3"],
    ['@cmd', "'@cmd"],
    ['\tTAB', "'\tTAB"]
  ])('guards formula injection for %j', (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it('guards and quotes when both are needed', () => {
    expect(csvCell('=HYPERLINK("http://evil","x")')).toBe(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(csvCell('\rcmd')).toBe(`"'\rcmd"`);
  });

  it('does not guard real negative numbers or normal text', () => {
    expect(csvCell(-250)).toBe('-250');
    expect(csvCell('Housr – Wakad')).toBe('Housr – Wakad');
  });

  it('writes plain numbers rounded to 2 decimals and blanks non-finite', () => {
    expect(csvCell(1155.004)).toBe('1155');
    expect(csvCell(12.345)).toBe('12.35');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(Number.NaN)).toBe('');
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('handles null, booleans and dates', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(true)).toBe('TRUE');
    expect(csvCell(false)).toBe('FALSE');
    expect(csvCell(new Date('2026-12-08T08:26:00.000Z'))).toBe('2026-12-08 13:56');
  });
});

describe('istDateTime', () => {
  it('formats instants in India time regardless of the runner zone', () => {
    expect(istDateTime('2026-12-08T08:26:00.000Z')).toBe('2026-12-08 13:56');
    expect(istDateTime('2026-12-07T18:30:00.000Z')).toBe('2026-12-08 00:00');
    expect(istDateTime(Date.UTC(2026, 11, 8, 8, 26))).toBe('2026-12-08 13:56');
  });

  it('treats zone-less sheet timestamps as India time', () => {
    expect(istDateTime('2026-12-08 13:56:44')).toBe('2026-12-08 13:56');
    expect(istDateTime('2026-12-08 00:05')).toBe('2026-12-08 00:05');
  });

  it('passes through unparseable values and blanks missing ones', () => {
    expect(istDateTime('garbage')).toBe('garbage');
    expect(istDateTime('')).toBe('');
    expect(istDateTime(null)).toBe('');
    expect(istDateTime(undefined)).toBe('');
  });
});

describe('toCsv / csvFileName', () => {
  const cols: CsvColumn<{ name: string; price: number | null }>[] = [
    { header: 'Name', value: r => r.name },
    { header: 'Price, INR', value: r => r.price }
  ];

  it('joins rows with CRLF and escapes headers', () => {
    expect(toCsv(cols, [{ name: 'A', price: 1 }, { name: '=B', price: null }])).toBe('Name,"Price, INR"\r\nA,1\r\n\'=B,');
    expect(toCsv(cols, [])).toBe('Name,"Price, INR"');
  });

  it('builds safe descriptive file names', () => {
    expect(csvFileName('Property Pricing', '2026-12-08', false, null, undefined, 'makemytrip')).toBe('housr-property-pricing_2026-12-08_makemytrip.csv');
    expect(csvFileName('x', '../../etc/passwd')).toBe('housr-x_etc-passwd.csv');
    expect(csvFileName('Reviews', 'Housr Wakad, Pune!')).toBe('housr-reviews_housr-wakad-pune.csv');
  });
});

describe('downloadCsv', () => {
  it('creates a UTF-8 BOM blob, clicks a download link and revokes the URL later', async () => {
    vi.useFakeTimers();
    const downloads = captureDownloads();
    const count = downloadCsv('housr-test.csv', [{ header: 'Price', value: (r: { p: number }) => r.p }], [{ p: 1155 }, { p: 2000 }]);
    expect(count).toBe(2);
    expect(downloads).toHaveLength(1);
    expect(downloads[0].fileName).toBe('housr-test.csv');
    expect(downloads[0].blob.type).toBe('text/csv;charset=utf-8');
    const csv = await readCsv(downloads[0].blob);
    expect(csv.bom).toBe(true);
    expect(csv.header).toEqual(['Price']);
    expect(csv.rows).toEqual([['1155'], ['2000']]);
    expect(document.querySelector('a[download]')).toBeNull(); // link removed
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/1');
  });
});
