// Comp set storage on a fake SpreadsheetApp (no Google calls).
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
function makeSheet() { const rows = []; return { rows, appendRow: r => rows.push([...r]), getRange: (row, col, nr = 1, nc = 1) => ({ setFontWeight() { return this; }, setValue: v => { while (rows.length < row) rows.push([]); rows[row - 1][col - 1] = v; }, setValues: vals => vals.forEach((v, i) => { while (rows.length < row + i) rows.push([]); v.forEach((x, j) => { rows[row - 1 + i][col - 1 + j] = x; }); }), getValues: () => rows.slice(row - 1, row - 1 + nr).map(r => { const o = r.slice(col - 1, col - 1 + nc); while (o.length < nc) o.push(''); return o; }), getDisplayValues: () => rows.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc).map(x => x == null ? '' : String(x))) }), getLastColumn: () => Math.max(0, ...rows.map(r => r.length)), getLastRow: () => rows.length, setFrozenRows() {}, deleteRow: n => rows.splice(n - 1, 1), getDataRange: () => ({ getValues: () => rows.map(r => [...r]), getDisplayValues: () => rows.map(r => r.map(x => x == null ? '' : String(x))) }) }; }
const sheets = {}; const ss = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet()) };
const out = s => ({ setMimeType() { return this; }, getContent: () => s });
const TOKEN = 'secret-token-123';
const ctx = { SpreadsheetApp: { getActive: () => ss }, PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k === 'TOKEN' ? TOKEN : null) }) }, Logger: { log() {} }, ContentService: { createTextOutput: out, MimeType: { JSON: 'json' } }, Utilities: { getUuid: () => 'u', formatDate: () => '2026-12-10 10:05:00' }, console };
vm.createContext(ctx); vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
const get = p => JSON.parse(ctx.doGet({ parameter: { token: TOKEN, ...p } }).getContent());
const post = b => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token: TOKEN, ...b }) }, parameter: {} }).getContent());
let n = 0; const t = (name, fn) => { fn(); n++; console.log('PASS', name); };

t('compSets with no sheets returns empty lists', () => {
  const r = get({ action: 'compSets' });
  assert.equal(r.ok, true); assert.deepEqual(r.data, { competitors: [], rules: [] });
});
t('import adds competitors and rules', () => {
  const r = post({ action: 'importCompSets', competitors: [
    { comp_set_id: 'ggn-5', competitor: 'Windchime 853', city: 'Gurugram', locality: 'Sec 38', product: 'Rooms with kitchenette', role: 'Direct product', baseline_rating: 4.3, baseline_reviews: 188, price_vs_housr: '1.15x' },
    { comp_set_id: 'GGN-5', competitor: 'Gill Comfort Inn Near Medanta', city: 'Gurugram', role: 'Core', baseline_rating: 4.7, baseline_reviews: '' }
  ], rules: [{ comp_set_id: 'GGN-5', housr_property: 'Housr 38 Medanta', room_type: 'Studio', floor: 1200, ceiling: 2400, target_index: 0.85, max_change_slot: 0.1, max_change_day: 0.2 }] });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.added, 2); assert.equal(r.rules, 1);
  const d = get({ action: 'compSets' }).data;
  assert.equal(d.competitors[0].comp_id, 'GGN-5-windchime-853');
  assert.equal(d.competitors[0].is_active, true);
  assert.equal(d.competitors[1].baseline_reviews, null, 'unknown review count stays empty');
  assert.equal(d.rules[0].target_index, 0.85);
});
t('re-import updates in place and keeps links added since', () => {
  assert.equal(post({ action: 'updateCompetitor', comp_id: 'GGN-5-windchime-853', updates: { makemytrip_url: 'https://www.makemytrip.com/hotels/hotel-details/?hotelId=1' } }).ok, true);
  const r = post({ action: 'importCompSets', competitors: [{ comp_set_id: 'GGN-5', competitor: 'Windchime 853', role: 'Core' }], rules: [] });
  assert.equal(r.updated, 1); assert.equal(r.added, 0);
  const c = get({ action: 'compSets' }).data.competitors.find(x => x.comp_id === 'GGN-5-windchime-853');
  assert.equal(c.role, 'Core'); assert.ok(c.makemytrip_url.includes('hotelId=1'));
});
t('only makemytrip.com / goibibo.com https links are accepted', () => {
  for (const url of ['http://www.makemytrip.com/x', 'https://www.makemytrip.global/hotels/x', 'https://makemytrip.com.evil.io/x', 'javascript:alert(1)'])
    assert.equal(post({ action: 'updateCompetitor', comp_id: 'GGN-5-windchime-853', updates: { makemytrip_url: url } }).ok, false, url);
  assert.equal(post({ action: 'updateCompetitor', comp_id: 'GGN-5-windchime-853', updates: { goibibo_url: 'https://www.makemytrip.com/x' } }).ok, false);
  assert.equal(post({ action: 'updateCompetitor', comp_id: 'GGN-5-windchime-853', updates: { goibibo_url: 'https://www.goibibo.com/hotels/x/' } }).ok, true);
});
t('update refuses unknown fields, bad roles and missing ids', () => {
  assert.equal(post({ action: 'updateCompetitor', comp_id: 'GGN-5-windchime-853', updates: { comp_id: 'x' } }).ok, false);
  assert.equal(post({ action: 'updateCompetitor', comp_id: 'GGN-5-windchime-853', updates: { role: 'Boss' } }).ok, false);
  assert.equal(post({ action: 'updateCompetitor', comp_id: 'nope', updates: { notes: 'x' } }).ok, false);
});
t('add competitor: formula text stored as plain text; duplicates refused', () => {
  const r = post({ action: 'addCompetitor', comp_set_id: 'GGN-5', competitor: '=HYPERLINK("x")', city: 'Gurugram' });
  assert.equal(r.ok, true); assert.ok(r.data.competitor.startsWith("'="));
  assert.equal(post({ action: 'addCompetitor', comp_set_id: 'GGN-5', competitor: 'Windchime 853' }).ok, false);
  assert.equal(post({ action: 'addCompetitor', comp_set_id: 'bad id!', competitor: 'X' }).ok, false);
});
t('remove needs the exact name', () => {
  const id = get({ action: 'compSets' }).data.competitors.find(c => c.competitor.includes('HYPERLINK')).comp_id;
  assert.equal(post({ action: 'removeCompetitor', comp_id: id, competitor: 'Windchime 853' }).ok, false);
  assert.equal(post({ action: 'removeCompetitor', comp_id: id, competitor: `'=HYPERLINK("x")` }).ok, true);
  assert.equal(get({ action: 'compSets' }).data.competitors.length, 2);
});
t('rate rule update: numbers and notes only', () => {
  assert.equal(post({ action: 'updateRateRule', housr_property: 'Housr 38 Medanta', updates: { floor: 1250, notes: 'ok' } }).ok, true);
  assert.equal(get({ action: 'compSets' }).data.rules[0].floor, 1250);
  assert.equal(post({ action: 'updateRateRule', housr_property: 'Housr 38 Medanta', updates: { ytd_arr: 1 } }).ok, false);
  assert.equal(post({ action: 'updateRateRule', housr_property: 'Nobody', updates: { floor: 1 } }).ok, false);
});
t('saveCompPrice appends to Comp_Raw only (never Raw / Summary / Property_Master)', () => {
  const r = post({ action: 'saveCompPrice', run_id: 'r1', checkin: '2026-12-10', checkout: '2026-12-11', comp_id: 'GGN-5-windchime-853', comp_set_id: 'GGN-5', competitor: 'Windchime 853', city: 'Gurugram', site: 'makemytrip', listed: 2000, after_discount: 1700, taxes: 204, final: 1904, sold_out: 'NO', rating: 4.3, scale: 5, ratings_count: 190 });
  assert.equal(r.ok, true);
  post({ action: 'saveCompPrice', run_id: 'r1', checkin: '2026-12-10', comp_id: 'GGN-5-gill', comp_set_id: 'GGN-5', competitor: 'Gill', site: 'goibibo', sold_out: 'YES' });
  assert.ok(!sheets.Raw && !sheets.Summary && !sheets.Property_Master);
  const d = get({ action: 'compPricing' }).data;
  assert.equal(d.length, 2); assert.equal(d[0].final, 1904); assert.equal(d[0].rating, 4.3); assert.equal(d[1].final, null); assert.equal(d[1].sold_out, 'YES');
  assert.equal(get({ action: 'compPricing', site: 'goibibo' }).data.length, 1);
  assert.equal(get({ action: 'compPricing', comp_set_id: 'GGN-6' }).data.length, 0);
  assert.equal(get({ action: 'compPricing', limit: '1' }).data[0].competitor, 'Gill', 'limit keeps newest');
});
t('saveCompPrice rejects bad input', () => {
  assert.equal(post({ action: 'saveCompPrice', comp_id: 'x', checkin: '2026-12-10', site: 'housr' }).ok, false);
  assert.equal(post({ action: 'saveCompPrice', comp_id: 'x', checkin: 'today', site: 'goibibo' }).ok, false);
  assert.equal(post({ action: 'saveCompPrice', checkin: '2026-12-10', site: 'goibibo' }).ok, false);
});
t('comp actions need the token', () => {
  for (const action of ['saveCompPrice', 'addCompetitor', 'updateCompetitor', 'removeCompetitor', 'updateRateRule', 'importCompSets'])
    assert.equal(JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ token: 'bad', action }) } }).getContent()).ok, false, action);
  assert.equal(JSON.parse(ctx.doGet({ parameter: { action: 'compSets', token: 'bad' } }).getContent()).ok, false);
});
console.log(`Comp sets: ${n} checks passed`);
