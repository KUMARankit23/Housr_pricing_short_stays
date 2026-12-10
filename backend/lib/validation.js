/**
 * Input validation for API routes. Each validator returns
 * { value } on success or { error } with a message safe to show users.
 */

export const VALID_SITES = ['housr', 'makemytrip', 'goibibo'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function optionalText(value, name, maxLength) {
  if (value === undefined || value === '') return { value: undefined };
  if (typeof value !== 'string') return { error: `${name} must be text` };
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return { error: `${name} is too long` };
  return { value: trimmed || undefined };
}

function requiredText(value, name, maxLength) {
  const result = optionalText(value, name, maxLength);
  if (result.error) return result;
  if (!result.value) return { error: `${name} is required` };
  return result;
}

// A real calendar day: Date.parse alone accepts 2026-02-31 and rolls it into March.
function isCalendarDate(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function optionalDate(value, name) {
  if (value === undefined || value === '') return { value: undefined };
  if (typeof value !== 'string' || !isCalendarDate(value)) {
    return { error: `${name} must be a date in YYYY-MM-DD format` };
  }
  return { value };
}

function optionalInteger(value, name, min, max) {
  if (value === undefined || value === '') return { value: undefined };
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    return { error: `${name} must be a whole number from ${min} to ${max}` };
  }
  return { value: number };
}

function collect(checks) {
  const value = {};
  for (const [key, result] of Object.entries(checks)) {
    if (result.error) return { error: result.error };
    if (result.value !== undefined) value[key] = result.value;
  }
  return { value };
}

export function validatePricingQuery(query) {
  const site = query.site;
  if (site !== undefined && site !== '' && !VALID_SITES.includes(site)) {
    return { error: `site must be one of: ${VALID_SITES.join(', ')}` };
  }
  return collect({
    property: optionalText(query.property, 'property', 200),
    city: optionalText(query.city, 'city', 100),
    site: { value: site || undefined },
    from_date: optionalDate(query.fromDate, 'fromDate'),
    to_date: optionalDate(query.toDate, 'toDate'),
    limit: optionalInteger(query.limit, 'limit', 1, 10000)
  });
}

export function validateTrendsQuery(query) {
  if (!VALID_SITES.includes(query.site)) {
    return { error: `site must be one of: ${VALID_SITES.join(', ')}` };
  }
  return collect({
    property: requiredText(query.property, 'property', 200),
    site: { value: query.site },
    days: optionalInteger(query.days, 'days', 1, 365)
  });
}

export function validateNewProperty(body) {
  return collect({
    property_name: requiredText(body?.property_name, 'property_name', 150),
    city: requiredText(body?.city, 'city', 100)
  });
}

function optionalHttpsUrl(value, name) {
  if (value === undefined) return { value: undefined };
  if (value === null || value === '') return { value: '' };
  if (typeof value !== 'string' || value.length > 1000) return { error: `${name} must be a URL` };
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { error: `${name} must start with https://` };
    }
    return { value: parsed.toString() };
  } catch {
    return { error: `${name} must be a valid URL` };
  }
}

export function validatePropertyUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object' };
  }
  const allowed = ['housr_url', 'makemytrip_url', 'goibibo_url', 'is_active', 'notes'];
  const unknown = Object.keys(body).filter(key => !allowed.includes(key));
  if (unknown.length > 0) {
    return { error: `Unknown fields: ${unknown.join(', ')}` };
  }
  if (body.is_active !== undefined && typeof body.is_active !== 'boolean') {
    return { error: 'is_active must be true or false' };
  }
  const result = collect({
    housr_url: optionalHttpsUrl(body.housr_url, 'housr_url'),
    makemytrip_url: optionalHttpsUrl(body.makemytrip_url, 'makemytrip_url'),
    goibibo_url: optionalHttpsUrl(body.goibibo_url, 'goibibo_url'),
    notes: body.notes === '' ? { value: '' } : optionalText(body.notes, 'notes', 1000),
    is_active: { value: body.is_active }
  });
  if (result.error) return result;
  if (Object.keys(result.value).length === 0) return { error: 'Nothing to update' };
  return result;
}

export function validatePropertyId(id) {
  if (typeof id !== 'string' || !/^[\w.-]{1,100}$/.test(id)) {
    return { error: 'Invalid property id' };
  }
  return { value: id };
}

/** Optional filters for review / rating history: property, site, from, to (YYYY-MM-DD). */
export function validateHistoryQuery(query) {
  const site = query.site;
  if (site !== undefined && site !== '' && !['makemytrip', 'goibibo'].includes(site)) {
    return { error: 'site must be makemytrip or goibibo' };
  }
  return collect({
    property: optionalText(query.property, 'property', 200),
    city: optionalText(query.city, 'city', 100),
    site: { value: site || undefined },
    from: optionalDate(query.from, 'from'),
    to: optionalDate(query.to, 'to')
  });
}

// ---------------------------------------------------------------------------
// Comp sets
// ---------------------------------------------------------------------------
export const COMP_ROLES = ['Core', 'Direct product', 'Demand leader', 'Watch', 'Ceiling marker'];
const COMP_SET_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;
const OTA_HOSTS = { makemytrip_url: /(^|\.)makemytrip\.com$/i, goibibo_url: /(^|\.)goibibo\.com$/i };

function otaUrl(value, name) {
  if (value === undefined) return { value: undefined };
  if (value === null || value === '') return { value: '' };
  if (typeof value !== 'string' || value.length > 1000) return { error: `${name} must be a URL` };
  let parsed;
  try { parsed = new URL(value.trim()); } catch { return { error: `${name} must be a valid URL` }; }
  if (parsed.protocol !== 'https:') return { error: `${name} must start with https://` };
  if (!OTA_HOSTS[name].test(parsed.hostname)) {
    return { error: `${name} must be a ${name === 'makemytrip_url' ? 'makemytrip.com' : 'goibibo.com'} page` };
  }
  return { value: parsed.toString() };
}

export function validateCompPricingQuery(query) {
  const site = query.site;
  if (site !== undefined && site !== '' && !['makemytrip', 'goibibo'].includes(site)) {
    return { error: 'site must be makemytrip or goibibo' };
  }
  const set = query.compSetId;
  if (set !== undefined && set !== '' && (typeof set !== 'string' || !COMP_SET_ID.test(set))) {
    return { error: 'compSetId is not valid' };
  }
  return collect({
    comp_set_id: { value: set || undefined },
    site: { value: site || undefined },
    from_date: optionalDate(query.fromDate, 'fromDate'),
    to_date: optionalDate(query.toDate, 'toDate'),
    limit: optionalInteger(query.limit, 'limit', 1, 10000)
  });
}

function compRole(value) {
  if (value === undefined) return { value: undefined };
  if (!COMP_ROLES.includes(value)) return { error: `role must be one of: ${COMP_ROLES.join(', ')}` };
  return { value };
}

export function validateNewCompetitor(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object' };
  if (typeof body.comp_set_id !== 'string' || !COMP_SET_ID.test(body.comp_set_id)) {
    return { error: 'comp_set_id is required (for example GGN-5)' };
  }
  return collect({
    comp_set_id: { value: body.comp_set_id.toUpperCase() },
    competitor: requiredText(body.competitor, 'competitor', 150),
    city: optionalText(body.city, 'city', 100),
    locality: optionalText(body.locality, 'locality', 100),
    product: optionalText(body.product, 'product', 100),
    role: compRole(body.role),
    makemytrip_url: otaUrl(body.makemytrip_url, 'makemytrip_url'),
    goibibo_url: otaUrl(body.goibibo_url, 'goibibo_url'),
    notes: optionalText(body.notes, 'notes', 1000)
  });
}

export function validateCompetitorUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object' };
  const allowed = ['competitor', 'city', 'locality', 'product', 'role', 'makemytrip_url', 'goibibo_url', 'is_active', 'notes'];
  const unknown = Object.keys(body).filter(key => !allowed.includes(key));
  if (unknown.length > 0) return { error: `Unknown fields: ${unknown.join(', ')}` };
  if (body.is_active !== undefined && typeof body.is_active !== 'boolean') return { error: 'is_active must be true or false' };
  const result = collect({
    competitor: body.competitor === undefined ? { value: undefined } : requiredText(body.competitor, 'competitor', 150),
    city: optionalText(body.city, 'city', 100),
    locality: optionalText(body.locality, 'locality', 100),
    product: optionalText(body.product, 'product', 100),
    role: compRole(body.role),
    makemytrip_url: otaUrl(body.makemytrip_url, 'makemytrip_url'),
    goibibo_url: otaUrl(body.goibibo_url, 'goibibo_url'),
    notes: body.notes === '' ? { value: '' } : optionalText(body.notes, 'notes', 1000),
    is_active: { value: body.is_active }
  });
  if (result.error) return result;
  if (Object.keys(result.value).length === 0) return { error: 'Nothing to update' };
  return result;
}

export function validateCompId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(id)) return { error: 'Invalid competitor id' };
  return { value: id };
}

export function validateCompetitorRemoval(body) {
  return collect({ competitor: requiredText(body?.competitor, 'competitor', 160) });
}

export function validateRateRuleUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Request body must be a JSON object' };
  const numeric = { current_bar: [0, 100000], floor: [0, 100000], ceiling: [0, 100000], target_index: [0.3, 2], max_change_slot: [0, 1], max_change_day: [0, 1] };
  const allowed = ['housr_property', 'room_type', 'notes', ...Object.keys(numeric)];
  const unknown = Object.keys(body).filter(key => !allowed.includes(key));
  if (unknown.length > 0) return { error: `Unknown fields: ${unknown.join(', ')}` };
  const prop = requiredText(body.housr_property, 'housr_property', 150);
  if (prop.error) return prop;
  const updates = {};
  for (const [key, [min, max]] of Object.entries(numeric)) {
    if (body[key] === undefined) continue;
    if (body[key] === null || body[key] === '') { updates[key] = ''; continue; }
    const n = Number(body[key]);
    if (typeof body[key] === 'boolean' || !Number.isFinite(n) || n < min || n > max) return { error: `${key} must be a number from ${min} to ${max}` };
    updates[key] = n;
  }
  for (const [key, max] of [['room_type', 60], ['notes', 1000]]) {
    if (body[key] === undefined) continue;
    if (body[key] === '') { updates[key] = ''; continue; }
    const t = optionalText(body[key], key, max);
    if (t.error) return t;
    updates[key] = t.value;
  }
  if (Object.keys(updates).length === 0) return { error: 'Nothing to update' };
  if (typeof updates.floor === 'number' && typeof updates.ceiling === 'number' && updates.floor > updates.ceiling) {
    return { error: 'floor must not be above ceiling' };
  }
  return { value: { housr_property: prop.value, updates } };
}
