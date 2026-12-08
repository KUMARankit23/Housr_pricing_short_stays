import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  VALID_SITES,
  validatePricingQuery,
  validateTrendsQuery,
  validateNewProperty,
  validatePropertyUpdate,
  validatePropertyId,
  validateHistoryQuery
} from '../lib/validation.js';

const INJECTION_STRINGS = [
  "' OR '1'='1",
  "'; DROP TABLE properties; --",
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  '{{7*7}}',
  '${process.env.APPS_SCRIPT_TOKEN}',
  '../../etc/passwd',
  '%00',
  'Robert\u0000Tables'
];

const ok = (result) => {
  assert.equal(result.error, undefined, result.error);
  return result.value;
};
const fails = (result, pattern) => {
  assert.equal(typeof result.error, 'string');
  assert.equal(result.value, undefined);
  if (pattern) assert.match(result.error, pattern);
};

describe('validatePricingQuery', () => {
  test('empty query is valid', () => assert.deepEqual(ok(validatePricingQuery({})), {}));

  test('maps fromDate/toDate to from_date/to_date and trims text', () => {
    assert.deepEqual(ok(validatePricingQuery({
      property: '  Housr Wakad ', city: 'Pune', site: 'goibibo', fromDate: '2026-01-01', toDate: '2026-12-31', limit: '50'
    })), { property: 'Housr Wakad', city: 'Pune', site: 'goibibo', from_date: '2026-01-01', to_date: '2026-12-31', limit: 50 });
  });

  test('every valid site is accepted; others are not', () => {
    for (const site of VALID_SITES) assert.equal(ok(validatePricingQuery({ site })).site, site);
    for (const site of ['amazon', 'HOUSR', ' housr', ['housr'], { $ne: 'x' }, 1]) fails(validatePricingQuery({ site }), /site must be/);
  });

  test('empty strings are treated as absent', () => {
    assert.deepEqual(ok(validatePricingQuery({ property: '', city: '', site: '', fromDate: '', toDate: '', limit: '' })), {});
    assert.deepEqual(ok(validatePricingQuery({ property: '   ' })), {}, 'whitespace-only → absent');
  });

  test('length boundaries: property 200, city 100', () => {
    ok(validatePricingQuery({ property: 'p'.repeat(200), city: 'c'.repeat(100) }));
    fails(validatePricingQuery({ property: 'p'.repeat(201) }), /property is too long/);
    fails(validatePricingQuery({ city: 'c'.repeat(101) }), /city is too long/);
    ok(validatePricingQuery({ property: `  ${'p'.repeat(200)}  ` }), 'length checked after trim');
  });

  test('limit boundaries 1..10000, integers only', () => {
    assert.equal(ok(validatePricingQuery({ limit: '1' })).limit, 1);
    assert.equal(ok(validatePricingQuery({ limit: '10000' })).limit, 10000);
    for (const limit of ['0', '10001', '-1', '1.5', 'abc', 'NaN', 'Infinity', '9'.repeat(400), ['1', '2'], { $gt: 0 }]) {
      fails(validatePricingQuery({ limit }), /limit must be a whole number from 1 to 10000/);
    }
  });

  test('dates must be real YYYY-MM-DD calendar days', () => {
    ok(validatePricingQuery({ fromDate: '2024-02-29', toDate: '2026-12-31' }));
    for (const bad of [
      'yesterday', '2026-1-01', '2026-01-1', '26-01-01', '2026/01/01', '2026-01-01T00:00:00Z', ' 2026-01-01',
      '2026-13-01', '2026-00-10', '2026-01-32', '2026-02-29', '2026-02-31', '2026-04-31', ['2026-01-01'], { $gt: '' }
    ]) {
      fails(validatePricingQuery({ fromDate: bad }), /fromDate must be a date/);
    }
    fails(validatePricingQuery({ toDate: '2026-02-30' }), /toDate/);
  });

  test('objects and arrays (qs-style injection) are rejected for text fields', () => {
    fails(validatePricingQuery({ property: { $gt: '' } }), /property must be text/);
    fails(validatePricingQuery({ city: ['a', 'b'] }), /city must be text/);
  });

  test('injection-looking strings are passed through as plain text (no interpretation)', () => {
    for (const value of INJECTION_STRINGS) assert.equal(ok(validatePricingQuery({ property: value })).property, value.trim());
  });
});

describe('validateTrendsQuery', () => {
  test('requires a valid site and property', () => {
    assert.deepEqual(ok(validateTrendsQuery({ property: 'X', site: 'housr', days: '30' })), { property: 'X', site: 'housr', days: 30 });
    fails(validateTrendsQuery({ property: 'X' }), /site must be/);
    fails(validateTrendsQuery({ property: 'X', site: '' }), /site must be/);
    fails(validateTrendsQuery({ site: 'housr' }), /property is required/);
    fails(validateTrendsQuery({ site: 'housr', property: '   ' }), /property is required/);
    fails(validateTrendsQuery({ site: 'housr', property: { a: 1 } }), /property must be text/);
  });

  test('days boundaries 1..365', () => {
    ok(validateTrendsQuery({ property: 'X', site: 'housr', days: '1' }));
    ok(validateTrendsQuery({ property: 'X', site: 'housr', days: '365' }));
    for (const days of ['0', '366', '7.5', 'week']) fails(validateTrendsQuery({ property: 'X', site: 'housr', days }), /days must be/);
  });
});

describe('validateNewProperty', () => {
  test('requires property_name (≤150) and city (≤100)', () => {
    assert.deepEqual(ok(validateNewProperty({ property_name: ' A ', city: ' B ' })), { property_name: 'A', city: 'B' });
    ok(validateNewProperty({ property_name: 'n'.repeat(150), city: 'c'.repeat(100) }));
    fails(validateNewProperty({ property_name: 'n'.repeat(151), city: 'c' }), /too long/);
    fails(validateNewProperty({ property_name: 'n', city: 'c'.repeat(101) }), /too long/);
    fails(validateNewProperty({ city: 'c' }), /property_name is required/);
    fails(validateNewProperty({ property_name: 'n' }), /city is required/);
  });

  test('null, arrays, primitives and wrong types are rejected', () => {
    for (const body of [null, undefined, [], 'x', 5, { property_name: 5, city: 'c' }, { property_name: 'n', city: true }, { property_name: { $gt: '' }, city: 'c' }]) {
      fails(validateNewProperty(body));
    }
  });

  test('extra fields (including prototype pollution keys) are dropped, not forwarded', () => {
    const body = JSON.parse('{"property_name":"n","city":"c","__proto__":{"isAdmin":true},"token":"x","action":"deleteAll"}');
    const value = ok(validateNewProperty(body));
    assert.deepEqual(Object.keys(value).sort(), ['city', 'property_name']);
    assert.equal({}.isAdmin, undefined);
  });
});

describe('validatePropertyUpdate', () => {
  test('accepts each allowed field', () => {
    assert.deepEqual(ok(validatePropertyUpdate({ is_active: false })), { is_active: false });
    assert.deepEqual(ok(validatePropertyUpdate({ notes: '' })), { notes: '' });
    assert.deepEqual(ok(validatePropertyUpdate({ notes: ' hi ' })), { notes: 'hi' });
    assert.deepEqual(ok(validatePropertyUpdate({ housr_url: 'https://housr.in/p/1' })), { housr_url: 'https://housr.in/p/1' });
    assert.deepEqual(ok(validatePropertyUpdate({ goibibo_url: ' http://goibibo.com/x ' })), { goibibo_url: 'http://goibibo.com/x' });
    assert.deepEqual(ok(validatePropertyUpdate({ makemytrip_url: null })), { makemytrip_url: '' }, 'null clears a URL');
    assert.deepEqual(ok(validatePropertyUpdate({ makemytrip_url: '' })), { makemytrip_url: '' });
  });

  test('rejects non-object bodies and empty updates', () => {
    for (const body of [null, undefined, [], [{ is_active: true }], 'x', 1]) fails(validatePropertyUpdate(body), /JSON object/);
    fails(validatePropertyUpdate({}), /Nothing to update/);
    fails(validatePropertyUpdate({ notes: undefined }), /Nothing to update/);
  });

  test('unknown fields are rejected, including __proto__ / constructor / prototype', () => {
    fails(validatePropertyUpdate({ role: 'admin' }), /Unknown fields: role/);
    fails(validatePropertyUpdate(JSON.parse('{"__proto__":{"polluted":1},"is_active":true}')), /Unknown fields: __proto__/);
    fails(validatePropertyUpdate({ constructor: { prototype: { polluted: 1 } }, is_active: true }), /Unknown fields: constructor/);
    fails(validatePropertyUpdate({ prototype: {}, notes: 'x' }), /Unknown fields: prototype/);
    assert.equal({}.polluted, undefined);
  });

  test('is_active must be a real boolean', () => {
    for (const value of ['true', 1, 0, null, 'false', {}]) fails(validatePropertyUpdate({ is_active: value }), /is_active/);
  });

  test('URLs: only http(s), ≤1000 chars, must parse', () => {
    for (const url of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'ftp://x.y', 'vbscript:msgbox']) {
      fails(validatePropertyUpdate({ housr_url: url }), /must start with https/);
    }
    for (const url of ['not a url', '//evil.com', '/relative']) fails(validatePropertyUpdate({ housr_url: url }), /valid URL/);
    fails(validatePropertyUpdate({ housr_url: `https://x.com/${'a'.repeat(1000)}` }), /must be a URL/);
    fails(validatePropertyUpdate({ housr_url: 42 }), /must be a URL/);
    fails(validatePropertyUpdate({ housr_url: { href: 'https://x' } }), /must be a URL/);
  });

  test('URL output is normalised by the URL parser (XSS in path is encoded)', () => {
    const { housr_url: url } = ok(validatePropertyUpdate({ housr_url: 'https://x.com/"><script>alert(1)</script>' }));
    assert.doesNotMatch(url, /[<>"]/);
  });

  test('notes length ≤ 1000 and must be text', () => {
    ok(validatePropertyUpdate({ notes: 'n'.repeat(1000) }));
    fails(validatePropertyUpdate({ notes: 'n'.repeat(1001) }), /notes is too long/);
    fails(validatePropertyUpdate({ notes: ['x'] }), /notes must be text/);
  });
});

describe('validatePropertyId', () => {
  test('accepts word characters, dots and dashes up to 100', () => {
    for (const id of ['abc', 'ABC-123', 'a_b.c', 'x'.repeat(100), '1']) assert.equal(ok(validatePropertyId(id)), id);
  });
  test('rejects traversal, separators, injection, empty, too long and non-strings', () => {
    for (const id of [
      '', 'x'.repeat(101), '../etc/passwd', '..\\..\\win.ini', 'a/b', 'a b', "1' OR '1'='1", '<script>', 'a%2Fb',
      'a\u0000b', 'naïve', 'a\nb', null, undefined, 5, ['a'], { $gt: '' }
    ]) {
      fails(validatePropertyId(id), /Invalid property id/);
    }
  });
  test('documented: dot-only ids such as ".." pass the pattern (harmless: sent as a JSON field, never a path)', () => {
    assert.equal(ok(validatePropertyId('..')), '..');
  });
});

describe('validateHistoryQuery', () => {
  test('only makemytrip / goibibo sites', () => {
    assert.equal(ok(validateHistoryQuery({ site: 'goibibo' })).site, 'goibibo');
    assert.equal(ok(validateHistoryQuery({ site: 'makemytrip' })).site, 'makemytrip');
    for (const site of ['housr', 'amazon', ['goibibo'], { $ne: 1 }]) fails(validateHistoryQuery({ site }), /site must be makemytrip or goibibo/);
  });
  test('from / to dates and text filters', () => {
    assert.deepEqual(ok(validateHistoryQuery({ property: ' P ', city: 'C', from: '2026-01-01', to: '2026-01-31' })),
      { property: 'P', city: 'C', from: '2026-01-01', to: '2026-01-31' });
    fails(validateHistoryQuery({ from: '2026-02-30' }), /from must be a date/);
    fails(validateHistoryQuery({ to: 'today' }), /to must be a date/);
    fails(validateHistoryQuery({ property: 'p'.repeat(201) }), /too long/);
    fails(validateHistoryQuery({ city: { a: 1 } }), /city must be text/);
  });
});
