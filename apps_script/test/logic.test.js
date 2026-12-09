// Fake SpreadsheetApp + run Code.gs functions.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const reads = [];   // rows read per getRange().getDisplayValues() call
function makeSheet() {
  const rows = [];
  return {
    rows,
    appendRow: (r) => rows.push([...r]),
    getRange: (row, col, nr = 1, nc = 1) => ({
      setFontWeight() { return this; },
      setValue: (v) => { while (rows.length < row) rows.push([]); rows[row - 1][col - 1] = v; },
      setValues: (vals) => { vals.forEach((v, i) => { while (rows.length < row + i) rows.push([]); v.forEach((x, j) => { rows[row - 1 + i][col - 1 + j] = x; }); }); },
      getValues: () => rows.slice(row - 1, row - 1 + nr).map((r) => r.slice(col - 1, col - 1 + nc)),
      getDisplayValues: () => { reads.push(nr); return rows.slice(row - 1, row - 1 + nr).map((r) => r.slice(col - 1, col - 1 + nc).map((x) => (x == null ? '' : String(x)))); }
    }),
    getLastColumn: () => Math.max(0, ...rows.map((r) => r.length)),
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
assert.equal(out.data[0].final, null, 'short rows are padded: missing columns read as empty, not undefined');
assert.equal(out.data[0].listed, 103);

// Pricing on a big sheet: only the newest chunk is read when it already satisfies the limit,
// so request time stays bounded as the Raw sheet grows for years.
const big = makeSheet(); sheets.Raw = big;
big.appendRow(['captured_at', 'checkin', 'checkout', 'property', 'city', 'site', 'plan', 'listed', 'pd', 'ad', 'cn', 'ca', 'tx', 'final', 'ct', 'mm', 'so', 'li']);
const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString().slice(0, 10);
for (let i = 0; i < 9000; i++) big.appendRow([`${day(Math.floor(i / 66))} 13:00`, day(Math.floor(i / 66)), '', i % 500 === 0 ? 'Rare' : 'P', 'C', 'goibibo', '', 1000, 0, 900, '', '', 90, 990, 990, 'NO', 'NO', 'yes']);
reads.length = 0;
const newest = ctx.getPricingRecords(ss, { limit: '100' });
assert.equal(newest.data.length, 100);
assert.deepEqual(reads, [2000], 'one chunk read, not the whole sheet');
assert.equal(newest.data[99].checkin, day(Math.floor(8999 / 66)), 'newest row is last');
reads.length = 0;
const rare = ctx.getPricingRecords(ss, { property: 'Rare', limit: '10' });
assert.equal(rare.data.length, 10, 'filtered rows are found across chunks');
assert.ok(rare.data.every((r) => r.property === 'Rare'));
assert.deepEqual(reads, [2000, 2000, 2000], 'reading stops once enough filtered rows are found');
reads.length = 0;
const all = ctx.getPricingRecords(ss, { limit: '999999' });
assert.equal(all.data.length, 9000, 'limit is capped at 10,000 rows (sheet has 9,000)');
assert.deepEqual(reads, [2000, 2000, 2000, 2000, 1000], 'whole sheet in chunks, every row once');
const dated = ctx.getPricingRecords(ss, { from_date: day(130), to_date: day(131), limit: '10000' });
assert.ok(dated.data.length === 132 && dated.data.every((r) => r.checkin >= day(130) && r.checkin <= day(131)), 'date filter');
const none = ctx.getPricingRecords(ss, { property: 'Nobody', limit: '5' });
assert.equal(none.data.length, 0, 'no match returns nothing');
const empty = makeSheet(); sheets.Raw = empty; empty.appendRow(['captured_at']);
assert.deepEqual(ctx.getPricingRecords(ss, {}).data, [], 'header-only sheet');
const capped = makeSheet(); sheets.Raw = capped; capped.appendRow(['h']);
for (let i = 0; i < 10500; i++) capped.appendRow([`t${i}`, '2026-12-01', '', 'P', 'C', 'housr']);
assert.equal(ctx.getPricingRecords(ss, { limit: '50000' }).data.length, 10000, 'never more than 10,000 rows');
console.log('Apps Script logic: all checks passed');
