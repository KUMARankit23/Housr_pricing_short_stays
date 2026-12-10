// Comp set storage on a fake SpreadsheetApp (no Google calls).
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
function makeSheet() { const rows = []; return { rows, appendRow: r => rows.push([...r]), getRange: (row, col, nr = 1, nc = 1) => ({ setFontWeight() { return this; }, setValue: v => { while (rows.length < row) rows.push([]); rows[row - 1][col - 1] = v; }, setValues: vals => vals.forEach((v, i) => { while (rows.length < row + i) rows.push([]); v.forEach((x, j) => { rows[row - 1 + i][col - 1 + j] = x; }); }), getValues: () => rows.slice(row - 1, row - 1 + nr).map(r => { const o = r.slice(col - 1, col - 1 + nc); while (o.length < nc) o.push(''); return o; }), getDisplayValues: () => rows.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc).map(x => x == null ? '' : String(x))) }), getLastColumn: () => Math.max(0, ...rows.map(r => r.length)), getLastRow: () => rows.length, setFrozenRows() {}, deleteRow: n => rows.splice(n - 1, 1), getDataRange: () => ({ getValues: () => rows.map(r => [...r]), getDisplayValues: () => rows.map(r => r.map(x => x == null ? '' : String(x))) }) }; }
// Formatting calls the save path makes (freeze, widths, colours) do nothing on the fake sheet.
const lenient = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : (typeof k === 'string' ? () => lenient({}) : undefined)) });
const sheets = {}; const ss = lenient({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = lenient(makeSheet())) });
const out = s => ({ setMimeType() { return this; }, getContent: () => s });
const TOKEN = 'secret-token-123';
const cache = new Map(); let cacheBroken = false;
const CacheService = { getScriptCache: () => ({ get: k => { if (cacheBroken) throw new Error('cache down'); return cache.has(k) ? cache.get(k) : null; }, put: (k, v, ttl) => { if (cacheBroken) throw new Error('cache down'); assert.ok(k.length <= 250 && ttl <= 21600); cache.set(k, v); } }) };
const ctx = { SpreadsheetApp: { getActive: () => ss }, CacheService, PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k === 'TOKEN' ? TOKEN : null) }) }, Logger: { log() {} }, ContentService: { createTextOutput: out, MimeType: { JSON: 'json' } }, Utilities: { getUuid: () => 'u', formatDate: () => '2026-12-10 10:05:00' }, console };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
const post = b => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token: TOKEN, ...b }) }, parameter: {} }).getContent());
let n = 0; const t = (name, fn) => { fn(); n++; console.log('PASS', name); };
const compRows = () => (sheets.Comp_Raw ? sheets.Comp_Raw.rows.length - 1 : 0);
const rawRows = () => (sheets.Raw ? sheets.Raw.rows.length - 1 : 0);
const comp = { action: 'saveCompPrice', comp_id: 'GGN-5-vivid', comp_set_id: 'GGN-5', competitor: 'Vivid', site: 'makemytrip', checkin: '2026-12-10', checkout: '2026-12-11', after_discount: 2452, taxes: 671, final: 3123, sold_out: 'NO' };
const housr = { property: 'Housr Wakad', city: 'Pune', site: 'housr', checkin: '2026-12-09', checkout: '2026-12-10', listed: 1414.29, after_discount: 1414.29, taxes: 70.72, final: 1485.01, sold_out: 'NO' };

t('competitor save retried after a lost reply is written once', () => {
  const a = post({ ...comp, capture_id: 'run1|comp|GGN-5-vivid|makemytrip|2026-12-10' });
  const b = post({ ...comp, after_discount: 2289, capture_id: 'run1|comp|GGN-5-vivid|makemytrip|2026-12-10' });
  assert.equal(a.ok, true); assert.equal(a.action, 'saved');
  assert.equal(b.ok, true); assert.equal(b.action, 'duplicate');
  assert.equal(compRows(), 1);
});
t('same competitor in the next run is a new row', () => {
  post({ ...comp, capture_id: 'run2|comp|GGN-5-vivid|makemytrip|2026-12-10' });
  assert.equal(compRows(), 2);
});
t('Housr save retried after a lost reply is written once', () => {
  const a = post({ ...housr, capture_id: 'run1|Housr Wakad|housr|2026-12-09' });
  const b = post({ ...housr, capture_id: 'run1|Housr Wakad|housr|2026-12-09' });
  assert.equal(a.ok, true, JSON.stringify(a)); assert.equal(b.action, 'duplicate');
  assert.equal(rawRows(), 1);
});
t('saves without capture_id (popup, older extension) are always written', () => {
  post(housr); post(housr);
  assert.equal(rawRows(), 3);
});
t('cache outage never loses a save', () => {
  cacheBroken = true;
  const r = post({ ...comp, capture_id: 'run3|comp|x|makemytrip|2026-12-10' });
  cacheBroken = false;
  assert.equal(r.ok, true); assert.equal(compRows(), 3);
});
t('very long capture_id is cut to a valid cache key', () => {
  const r = post({ ...comp, capture_id: 'r|' + 'z'.repeat(600) });
  assert.equal(r.ok, true);
});
console.log(`Duplicate guard: ${n} checks passed`);
