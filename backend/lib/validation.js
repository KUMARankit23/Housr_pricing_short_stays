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
