// Room availability (our empty rooms per night) from the separate bookings spreadsheet, on a fake SpreadsheetApp.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const TOKEN = 'secret-token-123';
const tab = (name, gid, rows) => ({ getName: () => name, getSheetId: () => gid, getDataRange: () => ({ getDisplayValues: () => rows.map(r => r.map(String)) }) });
const AVAIL = [['Property', 'City', 'Total', 'Rates', '12-11'], ['Housr Wakad', 'Pune', '517', '1850', '0']];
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
t('returns only the availability tab, by name', () => {
  props = { SS_BOOKINGS_SHEET_ID: 'sheet-1' }; opened = [];
  const booked = tab('Daily Booked', 0, [['revenue', 'secret']]);
  book = { getSheetByName: n => (n === 'Daily Availability SS Rooms' ? tab(n, 624527905, AVAIL) : n === 'Daily Booked' ? booked : null), getSheets: () => [] };
  const r = get({ action: 'roomAvailability', token: TOKEN });
  assert.equal(r.ok, true); assert.deepEqual(r.data, AVAIL); assert.deepEqual(opened, ['sheet-1']);
  assert.ok(!JSON.stringify(r).includes('revenue'), 'booking / revenue tabs are never sent');
});
t('falls back to the tab id when the tab was renamed', () => {
  book = { getSheetByName: () => null, getSheets: () => [tab('Daily Booked', 0, [['x']]), tab('Avail (renamed)', 624527905, AVAIL)] };
  assert.deepEqual(get({ action: 'roomAvailability', token: TOKEN }).data, AVAIL);
});
t('missing tab: a clear error', () => {
  book = { getSheetByName: () => null, getSheets: () => [tab('Daily Booked', 0, [['x']])] };
  const r = get({ action: 'roomAvailability', token: TOKEN });
  assert.equal(r.ok, false); assert.match(r.error, /not found/);
});
console.log(n + ' room availability tests passed');
