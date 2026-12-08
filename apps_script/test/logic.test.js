// Fake SpreadsheetApp + run Code.gs functions.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
function makeSheet() {
  const rows = [];
  return {
    rows,
    appendRow: (r) => rows.push([...r]),
    getRange: (row, col, nr = 1, nc = 1) => ({
      setFontWeight() { return this; },
      setValue: (v) => { while (rows.length < row) rows.push([]); rows[row - 1][col - 1] = v; },
      setValues: (vals) => { vals.forEach((v, i) => { while (rows.length < row + i) rows.push([]); v.forEach((x, j) => { rows[row - 1 + i][col - 1 + j] = x; }); }); },
      getValues: () => rows.slice(row - 1, row - 1 + nr).map((r) => r.slice(col - 1, col - 1 + nc))
    }),
    getLastRow: () => rows.length,
    setFrozenRows() {},
    getDataRange: () => ({ getValues: () => rows.map((r) => [...r]), getDisplayValues: () => rows.map((r) => r.map(String)) })
  };
}
const sheets = {};
const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet()) };
const ctx = { SpreadsheetApp: { getActive: () => ss }, PropertiesService: {}, Logger: { log() {} }, ContentService: {}, Utilities: { getUuid: () => 'u' }, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(require('path').join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
const rv = (id, text) => ({ id, rating: 4, title: '', text, author: 'Gaurav T.', traveller: 'Couple', when: '26 Nov, 2026', stay_date: '2026-11-26', stay_precision: 'day' });
const payload = (reviews) => ({ property: 'Housr Wakad', city: 'Pune', site: 'goibibo', rating: 3.8, scale: 5, label: '', ratings_count: 401, reviews_count: 127, reviews_json: JSON.stringify(reviews) });

let r1 = ctx.saveReviews(ss, payload([rv('go-1', 'a'), rv('go-2', 'b'), rv('go-2', 'b dup in batch')]));
assert.deepEqual([r1.ok, r1.new_reviews, r1.seen_again], [true, 2, 0]);
let r2 = ctx.saveReviews(ss, { ...payload([rv('go-2', 'b'), rv('go-3', 'c')]), ratings_count: 405 });
assert.deepEqual([r2.new_reviews, r2.seen_again], [1, 1]);
const log = ctx.readSheetObjects(ss, 'Review_Log', vm.runInContext('REVIEW_LOG_HEAD', ctx));
assert.equal(log.length, 3, 'each review stored once');
assert.ok(log.find((x) => x.review_id === 'go-2').last_seen >= log.find((x) => x.review_id === 'go-2').first_seen);
const hist = ctx.readSheetObjects(ss, 'Rating_History', vm.runInContext('RATING_HISTORY_HEAD', ctx));
assert.deepEqual(hist.map((h) => h.ratings_count), [401, 405], 'one history row per run');
assert.equal(ctx.getReviews(ss).length, 1, 'snapshot keeps one row per property+site');

// Pricing: newest rows are kept when the limit is reached
const raw = makeSheet(); sheets.Raw = raw;
raw.appendRow(['captured_at', 'checkin', 'checkout', 'property', 'city', 'site']);
for (let i = 1; i <= 5; i++) raw.appendRow([`2026-12-0${i} 10:00`, `2026-12-0${i}`, '', 'P', 'C', 'housr', '', 100 + i]);
const out = ctx.getPricingRecords(ss, { limit: '3' });
assert.deepEqual(out.data.map((r) => r.checkin), ['2026-12-03', '2026-12-04', '2026-12-05'], 'limit keeps the newest, oldest-first order');
console.log('Apps Script logic: all checks passed');
