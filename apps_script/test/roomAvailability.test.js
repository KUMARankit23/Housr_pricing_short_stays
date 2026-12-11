// Room availability (our empty rooms per night) from the separate bookings spreadsheet, on a fake SpreadsheetApp.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const TOKEN = 'secret-token-123';
const tab = (name, gid, rows) => ({ getName: () => name, getSheetId: () => gid, getDataRange: () => ({ getDisplayValues: () => rows.map(r => r.map(String)) }) });
const AVAIL = [['Property', 'City', 'Total', 'Rates', '12-11'], ['Housr Wakad', 'Pune', '517', '1850', '0']];
// Daily Booked as the sheet shows it: a date over Nights + Revenue; city rows carry ARR in the city cell.
const BOOKED = [
  ['Property Name', 'City', 'Total', '', '10.Dec', '', '11.Dec', ''],
  ['', 'ARR', 'Nights', 'Revenue', 'Nights', 'Revenue', 'Nights', 'Revenue'],
  ['Gurgaon', '1,510.11', '1,692', '25,55,111', '124', '1,77,436', '102', '1,60,812'],
  ['Housr Wakad', 'Pune', '636', '10,54,283', '32', '54,349', '45', '78,886'],
  ['', '', '', '', '', '', '', '']
];
const SOLD = [['Property', 'City', '10.Dec', '11.Dec'], ['Housr Wakad', 'Pune', '32', '45']];
// Daily ARR: day/month/year headers; city rows carry a number in the city cell.
const ARR = [['Property Name', 'City', '10/12/2026', '11/12/2026'], ['Gurgaon', '1,510.11', '1,400', '1,450'], ['Housr Wakad', 'Pune', '1,698', '1,753']];
const PRICE = [['Property', 'City', '10/12/2026', '11/12/2026'], ['Housr Wakad', 'Pune', '1,698', '1,753']];
let props = {}; let opened = []; let book = null;
const ctx = {
  SpreadsheetApp: { getActive: () => ({ getSheetByName: () => null }), openById: id => { opened.push(id); return book; } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k === 'TOKEN' ? TOKEN : (props[k] ?? null)) }) },
  Logger: { log() {} }, ContentService: { createTextOutput: s => ({ setMimeType() { return this; }, getContent: () => s }), MimeType: { JSON: 'json' } },
  Utilities: { getUuid: () => 'u', formatDate: () => '' }, console
};
vm.createContext(ctx); vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
const get = p => JSON.parse(ctx.doGet({ parameter: p }).getContent());
let n = 0; const t = (name, fn) => { fn(); n++; console.log('PASS', name); };

t('needs the token', () => {
  assert.equal(get({ action: 'roomAvailability', token: 'wrong' }).ok, false);
});
t('not set up: a clear error, no spreadsheet opened', () => {
  props = {}; opened = [];
  const r = get({ action: 'roomAvailability', token: TOKEN });
  assert.equal(r.ok, false); assert.match(r.error, /SS_BOOKINGS_SHEET_ID/); assert.equal(opened.length, 0);
});
t('returns availability, the Nights of Daily Booked and the Daily ARR price per night (no revenue, no city rows)', () => {
  props = { SS_BOOKINGS_SHEET_ID: 'sheet-1' }; opened = [];
  book = { getSheetByName: n => (n === 'Daily Availability SS Rooms' ? tab(n, 624527905, AVAIL) : n === 'Daily Booked' ? tab(n, 0, BOOKED) : n === 'Daily ARR' ? tab(n, 1923776390, ARR) : null), getSheets: () => [] };
  const r = get({ action: 'roomAvailability', token: TOKEN });
  assert.equal(r.ok, true); assert.deepEqual(r.data, { available: AVAIL, sold: SOLD, price: PRICE }); assert.deepEqual(opened, ['sheet-1']);
  const sent = JSON.stringify(r);
  for (const secret of ['54,349', '78,886', '10,54,283', '1,510.11', '1,77,436', 'Revenue', 'Gurgaon']) assert.ok(!sent.includes(secret), secret + ' must not be sent');
});
t('rooms sold = the column under the date, even when the Nights/Revenue labels are shifted (real sheet, 11 Dec 2026)', () => {
  // A stray "Nights" label at 19.Dec's revenue column shifts the labels after it by one.
  const shifted = [
    ['Property Name', 'City', '19.Dec', '', '20.Dec', ''],
    ['', 'ARR', 'Nights', 'Nights', 'Revenue', 'Nights'],
    ['Housr Wakad', 'Pune', '40', '70,000', '45', '78,886']
  ];
  book = { getSheetByName: n => (n === 'Daily Availability SS Rooms' ? tab(n, 624527905, AVAIL) : n === 'Daily Booked' ? tab(n, 0, shifted) : null), getSheets: () => [] };
  const sold = get({ action: 'roomAvailability', token: TOKEN }).data.sold;
  assert.deepEqual(sold, [['Property', 'City', '19.Dec', '20.Dec'], ['Housr Wakad', 'Pune', '40', '45']]);
  assert.ok(!JSON.stringify(sold).includes('78,886') && !JSON.stringify(sold).includes('70,000'), 'no revenue');
});
t('no Daily Booked tab: availability still returned, sold empty', () => {
  book = { getSheetByName: n => (n === 'Daily Availability SS Rooms' ? tab(n, 624527905, AVAIL) : null), getSheets: () => [] };
  assert.deepEqual(get({ action: 'roomAvailability', token: TOKEN }).data, { available: AVAIL, sold: [], price: [] });
});
t('falls back to the tab id when the tab was renamed', () => {
  book = { getSheetByName: () => null, getSheets: () => [tab('Daily Booked', 0, [['x']]), tab('Avail (renamed)', 624527905, AVAIL)] };
  assert.deepEqual(get({ action: 'roomAvailability', token: TOKEN }).data.available, AVAIL);
});
t('missing tab: a clear error', () => {
  book = { getSheetByName: () => null, getSheets: () => [tab('Daily Booked', 0, [['x']])] };
  const r = get({ action: 'roomAvailability', token: TOKEN });
  assert.equal(r.ok, false); assert.match(r.error, /not found/);
});
console.log(n + ' room availability tests passed');
