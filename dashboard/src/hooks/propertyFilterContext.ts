import { createContext, useContext } from 'react';

/** One Housr property, identified by its name and city (as written in the pricing sheet). */
export interface PropertyRef {
  name: string;
  city: string;
}

export interface PropertyFilterValue {
  /** The property every page is narrowed to, or null for all properties. */
  selected: PropertyRef | null;
  select: (property: PropertyRef) => void;
  clear: () => void;
  /** The city every page is narrowed to (see lib/portfolio CITIES), or null for all cities. */
  city: string | null;
  /** Choose a city (null = all). Clears a chosen property that is in another city. */
  setCity: (city: string | null) => void;
  /** True when a property or a city is chosen. */
  active: boolean;
  /** True when a row for this property/city should be shown (always true with no filter). */
  matches: (name: string | null | undefined, city?: string | null) => boolean;
}

export const PropertyFilterContext = createContext<PropertyFilterValue | null>(null);

const norm = (value: string | null | undefined) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Same property? Names must match (case and spacing ignored); cities too, when both sides have one. */
export function sameProperty(name: string | null | undefined, city: string | null | undefined, target: PropertyRef): boolean {
  if (norm(name) !== norm(target.name)) return false;
  return !norm(city) || !norm(target.city) || norm(city) === norm(target.city);
}

const NO_FILTER: PropertyFilterValue = {
  selected: null,
  select: () => undefined,
  clear: () => undefined,
  city: null,
  setCity: () => undefined,
  active: false,
  matches: () => true
};

/** The global property filter. Outside the provider (e.g. isolated tests) nothing is filtered. */
export function usePropertyFilter(): PropertyFilterValue {
  return useContext(PropertyFilterContext) ?? NO_FILTER;
}
