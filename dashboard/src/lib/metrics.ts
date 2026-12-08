import type { PricingRecord } from '../types/pricing';

export type OTA = PricingRecord['site'];
export type Availability = 'available' | 'sold_out' | 'unknown';
export type PropertyIdentity = { id: string; name: string; city: string };

export interface PricingComparisonRow {
  property: string;
  city: string;
  checkin: string;
  checkout: string;
  capturedAt: string | null;
  records: Partial<Record<OTA, PricingRecord>>;
  lowestOTA: { site: OTA; price: number } | null;
  housrAvailability: Availability;
}

export type PricingRuleStatus =
  | 'Website too high'
  | 'Target met'
  | 'No website rate'
  | 'No competitor rate';

export type PricingSourceRemark =
  | { site: OTA; kind: 'missing_record' }
  | { site: OTA; kind: 'sold_out'; listed?: number }
  | { site: OTA; kind: 'unknown_availability' }
  | { site: OTA; kind: 'missing_final' }
  | { site: OTA; kind: 'coupon'; name: string; amount?: number }
  | { site: OTA; kind: 'mismatch' };

export interface PricingIntelligenceRow extends PricingComparisonRow {
  lowestCompetitor: { site: Exclude<OTA, 'housr'>; price: number } | null;
  websiteFinal: number | null;
  websiteTarget: number | null;
  priceCutNeeded: number | null;
  websiteCheaperThanOTA: number | null;
  status: PricingRuleStatus;
  remarks: PricingSourceRemark[];
}

export interface AvailabilityCounts {
  available: number;
  soldOut: number;
  unknown: number;
  total: number;
  excludedRecords: number;
}

export interface LatestAvailabilityRow {
  propertyId: string;
  property: string;
  city: string;
  site: OTA;
  record: PricingRecord;
  status: Availability;
}

export interface OverviewMetrics {
  totalProperties: number | null;
  totalObservations: number;
  averageListed: number | null;
  averageFinal: number | null;
  averagePropertyDiscount: number | null;
  averageCouponAmount: number | null;
  latestCapture: string | null;
  availability: AvailabilityCounts;
}

export interface PriceGapRow {
  property: string;
  city: string;
  checkin: string;
  capturedAt: string;
  housrPrice: number;
  competitorPrice: number;
  competitorOTA: OTA;
  gap: number;
  gapPercent: number;
}

export interface PriceGapSummary {
  rows: PriceGapRow[];
  aboveCount: number;
  comparedProperties: number;
  excludedProperties: number;
}

function finitePrice(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0;
}

function timestampValue(value: string | null | undefined): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

export function availabilityOf(record: PricingRecord | undefined): Availability {
  if (!record) return 'unknown';
  const value = String(record.soldOut ?? '').trim().toUpperCase();
  if (value === 'NO') return 'available';
  if (value === 'YES') return 'sold_out';
  return 'unknown';
}

function latestRecord(current: PricingRecord | undefined, candidate: PricingRecord): PricingRecord {
  if (!current || timestampValue(candidate.capturedAt) > timestampValue(current.capturedAt)) {
    return candidate;
  }
  return current;
}

export function derivePricingComparison(records: PricingRecord[]): PricingComparisonRow[] {
  const groups = new Map<string, PricingComparisonRow>();

  for (const record of records) {
    const key = JSON.stringify([record.property, record.city, record.checkin]);
    let row = groups.get(key);
    if (!row) {
      row = {
        property: record.property,
        city: record.city,
        checkin: record.checkin,
        checkout: record.checkout,
        capturedAt: null,
        records: {},
        lowestOTA: null,
        housrAvailability: 'unknown'
      };
      groups.set(key, row);
    }

    row.records[record.site] = latestRecord(row.records[record.site], record);
    if (timestampValue(record.capturedAt) > timestampValue(row.capturedAt)) {
      row.capturedAt = record.capturedAt;
    }
  }

  return Array.from(groups.values()).map(row => {
    const prices: Array<{ site: OTA; price: number }> = [];
    for (const [site, record] of Object.entries(row.records) as [OTA, PricingRecord][]) {
      if (availabilityOf(record) === 'available' && finitePrice(record.final)) {
        prices.push({ site, price: record.final });
      }
    }
    prices.sort((left, right) => left.price - right.price);
    return {
      ...row,
      lowestOTA: prices[0] ?? null,
      housrAvailability: availabilityOf(row.records.housr)
    };
  });
}

export function derivePricingIntelligenceRows(
  comparisons: PricingComparisonRow[]
): PricingIntelligenceRow[] {
  return comparisons.map(row => {
    const lowestCompetitor = (['makemytrip', 'goibibo'] as const)
      .map(site => ({ site, record: row.records[site] }))
      .filter((entry): entry is {
        site: Exclude<OTA, 'housr'>;
        record: PricingRecord & { final: number };
      } =>
        entry.record !== undefined
        && availabilityOf(entry.record) === 'available'
        && finitePrice(entry.record.final)
      )
      .map(entry => ({ site: entry.site, price: entry.record.final }))
      .sort((left, right) => left.price - right.price)[0] ?? null;

    const housr = row.records.housr;
    const websiteFinal = housr && availabilityOf(housr) === 'available' && finitePrice(housr.final)
      ? housr.final
      : null;
    const websiteTarget = lowestCompetitor ? lowestCompetitor.price * 0.9 : null;
    const priceCutNeeded = websiteFinal !== null && websiteTarget !== null
      ? Math.max(0, websiteFinal - websiteTarget)
      : null;
    const websiteCheaperThanOTA = websiteFinal !== null && lowestCompetitor
      ? (lowestCompetitor.price - websiteFinal) / lowestCompetitor.price * 100
      : null;
    const status: PricingRuleStatus = websiteFinal === null
      ? 'No website rate'
      : !lowestCompetitor || websiteTarget === null
        ? 'No competitor rate'
        : websiteFinal > websiteTarget
          ? 'Website too high'
          : 'Target met';
    const remarks: PricingSourceRemark[] = [];

    for (const site of ['housr', 'makemytrip', 'goibibo'] as const) {
      const record = row.records[site];
      if (!record) {
        remarks.push({ site, kind: 'missing_record' });
        continue;
      }

      const availability = availabilityOf(record);
      if (availability === 'sold_out') {
        remarks.push({
          site,
          kind: 'sold_out',
          ...(finitePrice(record.listed) ? { listed: record.listed } : {})
        });
      } else if (availability === 'unknown') {
        remarks.push({ site, kind: 'unknown_availability' });
      } else if (!finitePrice(record.final)) {
        remarks.push({ site, kind: 'missing_final' });
      }

      if (record.couponName?.trim()) {
        remarks.push({
          site,
          kind: 'coupon',
          name: record.couponName.trim(),
          ...(finitePrice(record.couponAmount) ? { amount: record.couponAmount } : {})
        });
      }
      if (record.mismatch?.trim().toUpperCase() === 'YES') {
        remarks.push({ site, kind: 'mismatch' });
      }
    }

    return {
      ...row,
      lowestCompetitor,
      websiteFinal,
      websiteTarget,
      priceCutNeeded,
      websiteCheaperThanOTA,
      status,
      remarks
    };
  });
}

function mean(values: Array<number | undefined>): number | null {
  const available = values.filter((value): value is number =>
    value !== undefined && Number.isFinite(value)
  );
  if (available.length === 0) return null;
  return available.reduce((sum, value) => sum + value, 0) / available.length;
}

function latestPropertiesByOTA(
  records: PricingRecord[],
  properties: PropertyIdentity[]
): { latest: Map<string, { propertyId: string; record: PricingRecord }>; excludedRecords: number } {
  const propertyGroups = new Map<string, PropertyIdentity[]>();
  for (const property of properties) {
    const key = JSON.stringify([property.name.trim(), property.city.trim()]);
    const matches = propertyGroups.get(key) ?? [];
    matches.push(property);
    propertyGroups.set(key, matches);
  }

  const uniquePropertyId = new Map<string, string>();
  for (const [key, matches] of propertyGroups) {
    if (matches.length === 1 && matches[0].id.trim()) {
      uniquePropertyId.set(key, matches[0].id.trim());
    }
  }

  const latest = new Map<string, { propertyId: string; record: PricingRecord }>();
  let excludedRecords = 0;
  for (const record of records) {
    const propertyId = uniquePropertyId.get(JSON.stringify([record.property.trim(), record.city.trim()]));
    if (!propertyId) {
      excludedRecords += 1;
      continue;
    }
    const key = `${propertyId}|${record.site}`;
    const current = latest.get(key);
    latest.set(key, {
      propertyId,
      record: latestRecord(current?.record, record)
    });
  }
  return { latest, excludedRecords };
}

export function deriveLatestAvailabilityRows(
  records: PricingRecord[],
  properties: PropertyIdentity[]
): LatestAvailabilityRow[] {
  const { latest } = latestPropertiesByOTA(records, properties);
  return Array.from(latest.values()).map(({ propertyId, record }) => ({
    propertyId,
    property: record.property,
    city: record.city,
    site: record.site,
    record,
    status: availabilityOf(record)
  }));
}

export function deriveAvailabilityCounts(
  records: PricingRecord[],
  properties: PropertyIdentity[]
): AvailabilityCounts {
  const { latest, excludedRecords } = latestPropertiesByOTA(records, properties);
  const counts: AvailabilityCounts = {
    available: 0,
    soldOut: 0,
    unknown: 0,
    total: latest.size,
    excludedRecords
  };
  for (const { record } of latest.values()) {
    const status = availabilityOf(record);
    if (status === 'available') counts.available += 1;
    else if (status === 'sold_out') counts.soldOut += 1;
    else counts.unknown += 1;
  }
  return counts;
}

export function deriveOverviewMetrics(
  records: PricingRecord[],
  properties: PropertyIdentity[]
): OverviewMetrics {
  const ids = new Set(
    properties.map(property => property.id.trim()).filter(Boolean)
  );
  const timestamps = records
    .map(record => ({ value: timestampValue(record.capturedAt), capturedAt: record.capturedAt }))
    .filter(item => Number.isFinite(item.value))
    .sort((left, right) => right.value - left.value);

  return {
    totalProperties: ids.size > 0 ? ids.size : null,
    totalObservations: records.length,
    averageListed: mean(records.map(record => finitePrice(record.listed) ? record.listed : undefined)),
    averageFinal: mean(records.map(record => finitePrice(record.final) ? record.final : undefined)),
    averagePropertyDiscount: mean(records.map(record => record.propertyDiscount)),
    averageCouponAmount: mean(records.map(record => record.couponAmount)),
    latestCapture: timestamps[0]?.capturedAt ?? null,
    availability: deriveAvailabilityCounts(records, properties)
  };
}

export function hasIncompletePricingData(records: PricingRecord[]): boolean {
  return records.some(record =>
    !record.property?.trim()
    || !record.city?.trim()
    || !record.checkin?.trim()
    || availabilityOf(record) === 'unknown'
    || (availabilityOf(record) === 'available' && !finitePrice(record.final))
  );
}

export function derivePriceGaps(
  rows: PricingComparisonRow[],
  properties: PropertyIdentity[]
): PriceGapRow[] {
  return derivePriceGapSummary(rows, properties).rows;
}

function latestRowsByProperty(rows: PricingComparisonRow[]): PricingComparisonRow[] {
  const latestByProperty = new Map<string, PricingComparisonRow>();
  for (const row of rows) {
    const key = JSON.stringify([row.property, row.city]);
    const current = latestByProperty.get(key);
    if (!current || timestampValue(row.capturedAt) > timestampValue(current.capturedAt)) {
      latestByProperty.set(key, row);
    }
  }
  return Array.from(latestByProperty.values());
}

export function derivePriceGapSummary(
  rows: PricingComparisonRow[],
  properties: PropertyIdentity[]
): PriceGapSummary {
  const allLatestRows = latestRowsByProperty(rows);
  const propertiesByNameCity = new Map<string, PropertyIdentity[]>();
  for (const property of properties) {
    const key = JSON.stringify([property.name.trim(), property.city.trim()]);
    const matches = propertiesByNameCity.get(key) ?? [];
    matches.push(property);
    propertiesByNameCity.set(key, matches);
  }
  const latestRows = allLatestRows.filter(row => {
    const key = JSON.stringify([row.property.trim(), row.city.trim()]);
    const matches = propertiesByNameCity.get(key) ?? [];
    return matches.length === 1 && Boolean(matches[0].id.trim());
  });
  const gaps: PriceGapRow[] = [];
  let comparedProperties = 0;
  for (const row of latestRows) {
    const housr = row.records.housr;
    const competitors = (['makemytrip', 'goibibo'] as const)
      .map(site => row.records[site])
      .filter((record): record is PricingRecord =>
        record !== undefined
        && availabilityOf(record) === 'available'
        && finitePrice(record.final)
      )
      .sort((left, right) => (left.final ?? Infinity) - (right.final ?? Infinity));
    const competitorRecord = competitors[0];
    if (
      !housr
      || availabilityOf(housr) !== 'available'
      || !finitePrice(housr.final)
      || !competitorRecord
      || !finitePrice(competitorRecord.final)
    ) continue;

    comparedProperties += 1;
    const gap = Math.max(0, housr.final - competitorRecord.final);
    if (gap <= 0) continue;
    gaps.push({
      property: row.property,
      city: row.city,
      checkin: row.checkin,
      capturedAt: row.capturedAt ?? '',
      housrPrice: housr.final,
      competitorPrice: competitorRecord.final,
      competitorOTA: competitorRecord.site,
      gap,
      gapPercent: gap / competitorRecord.final * 100
    });
  }
  const sortedGaps = gaps.sort((left, right) => right.gap - left.gap);
  return {
    rows: sortedGaps,
    aboveCount: sortedGaps.length,
    comparedProperties,
    excludedProperties: Math.max(0, allLatestRows.length - comparedProperties)
  };
}

export function deriveLatestChartRows(rows: PricingComparisonRow[]) {
  return latestRowsByProperty(rows).slice(0, 5).map(row => ({
    property: row.property || 'No data',
    housr: availabilityOf(row.records.housr) === 'available' && finitePrice(row.records.housr?.final)
      ? row.records.housr.final
      : null,
    makemytrip: availabilityOf(row.records.makemytrip) === 'available' && finitePrice(row.records.makemytrip?.final)
      ? row.records.makemytrip.final
      : null,
    goibibo: availabilityOf(row.records.goibibo) === 'available' && finitePrice(row.records.goibibo?.final)
      ? row.records.goibibo.final
      : null
  }));
}

export function deriveTrendData(records: PricingRecord[], property: string, city?: string) {
  const byDate = new Map<string, Partial<Record<OTA, PricingRecord>>>();
  for (const record of records) {
    if (
      record.property !== property
      || (city !== undefined && record.city !== city)
      || !record.checkin
    ) continue;
    const prices = byDate.get(record.checkin) ?? {};
    prices[record.site] = latestRecord(prices[record.site], record);
    byDate.set(record.checkin, prices);
  }

  const points = Array.from(byDate.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([checkin, byOTA]) => ({
      checkin,
      housr: finitePrice(byOTA.housr?.final) && availabilityOf(byOTA.housr) === 'available'
        ? byOTA.housr.final
        : null,
      makemytrip: finitePrice(byOTA.makemytrip?.final) && availabilityOf(byOTA.makemytrip) === 'available'
        ? byOTA.makemytrip.final
        : null,
      goibibo: finitePrice(byOTA.goibibo?.final) && availabilityOf(byOTA.goibibo) === 'available'
        ? byOTA.goibibo.final
        : null
    }));

  const observations = {
    housr: points.filter(point => point.housr !== null).length,
    makemytrip: points.filter(point => point.makemytrip !== null).length,
    goibibo: points.filter(point => point.goibibo !== null).length
  };
  return { points, observations };
}
