/**
 * Display text for every page: sidebar group, header eyebrow, banner description and the
 * "Key takeaways" tips. Presentation only: nothing here changes what a page loads or computes.
 */
export const PAGE_IDS = [
  'overview',
  'pricing',
  'intelligence',
  'compsets',
  'analytics',
  'management',
  'ratings',
  'logs',
  'settings'
] as const;

export type PageId = typeof PAGE_IDS[number];

export interface PageMeta {
  id: PageId;
  /** Sidebar label */
  label: string;
  /** Header title */
  title: string;
  /** Header eyebrow and sidebar group */
  group: string;
  /** One line shown in the banner */
  description: string;
  /** How to read the page (shown in the Key takeaways bar) */
  takeaways: string[];
  /** Fallback banner photo: public/brand/banners/housr-<n>.webp (real Housr rooms, from housrstays.com) */
  banner: BannerPhoto;
  /** The Housr property shown in the banner (its cover photo, see lib/propertyPhotos) */
  bannerProperty: string;
}

export type BannerPhoto = 1 | 2 | 3 | 4 | 5 | 6;
export const bannerUrl = (n: BannerPhoto) => `/brand/banners/housr-${n}.webp`;

export const NAV_GROUPS = ['Dashboard', 'Pricing', 'Portfolio', 'Data & settings'] as const;

export const PAGES: Record<PageId, PageMeta> = {
  overview: {
    id: 'overview', label: 'Overview', title: 'Dashboard Overview', group: 'Dashboard',
    description: 'a concise view of captured pricing and market availability for one stay night.',
    banner: 1,
    bannerProperty: 'Housr 78 Madhapur',
    takeaways: [
      'Pick a night in the date bar: every number on this page is for that night.',
      'The tiles count properties where Housr is cheapest, within 5% of, or above the lowest OTA price. Click a tile to filter the property board.',
      'Click a property on the board to open its detail; use Back to return here.'
    ]
  },
  pricing: {
    id: 'pricing', label: 'Property Pricing', title: 'Property Pricing', group: 'Pricing',
    description: 'compare captured prices and availability across Housr direct, MakeMyTrip and Goibibo.',
    banner: 2,
    bannerProperty: 'Housr 47 SS Plaza',
    takeaways: [
      'Each row is one property on one site for the selected night, from its latest capture.',
      'Sold-out listings are shown as sold out, never as a zero price.',
      'Use Download CSV to export exactly the rows on screen.'
    ]
  },
  intelligence: {
    id: 'intelligence', label: 'Pricing Intelligence', title: 'Pricing Intelligence', group: 'Pricing',
    description: 'observed price gaps between Housr and the OTAs, with data quality signals.',
    banner: 3,
    bannerProperty: 'Housr Sector 42',
    takeaways: [
      'A gap compares Housr with the same property on MakeMyTrip and Goibibo for the same night.',
      'Quality signals flag captures that need a second look before acting on them.'
    ]
  },
  compsets: {
    id: 'compsets', label: 'Comp Sets', title: 'Comp Sets', group: 'Pricing',
    description: 'how each Housr property is priced against its chosen competitors on the same OTA.',
    banner: 4,
    bannerProperty: 'Housr 24 Koramangala',
    takeaways: [
      'Index = Housr pre-tax price ÷ the competitors’ median pre-tax price, on the same OTA and night.',
      'A card without an index says why: sold out, not read yet, or not in the property list.',
      'Use Manage comp sets to add competitors and their links; Back returns to the analysis.'
    ]
  },
  analytics: {
    id: 'analytics', label: 'Historical Analytics', title: 'Historical Analytics', group: 'Pricing',
    description: 'recorded pricing observations over time, by property and site.',
    banner: 5,
    bannerProperty: 'Housr Malibu Town',
    takeaways: [
      'Pick a property and period to see how its captured prices moved.',
      'Gaps in a line mean no capture for that night, not a zero price.'
    ]
  },
  management: {
    id: 'management', label: 'Property Management', title: 'Property Management', group: 'Portfolio',
    description: 'the property list and OTA links the collector reads.',
    banner: 6,
    bannerProperty: 'Housr 49 Spaze IT',
    takeaways: [
      'Only active properties are collected.',
      'A missing link means that site is not collected for the property.'
    ]
  },
  ratings: {
    id: 'ratings', label: 'Ratings & Reviews', title: 'Ratings & Reviews', group: 'Portfolio',
    description: 'guest ratings and reviews from MakeMyTrip and Goibibo, by property, city and period.',
    banner: 2,
    bannerProperty: 'Housr Benson',
    takeaways: [
      'Filter by period, city, property and site; every chart and table follows the filters.',
      'Ratings are shown out of 5.'
    ]
  },
  logs: {
    id: 'logs', label: 'Collection Logs', title: 'Collection Logs', group: 'Data & settings',
    description: 'every captured record with its validation warnings.',
    banner: 3,
    bannerProperty: 'Housr 38 Medanta',
    takeaways: [
      'Newest captures first; each row shows the site, property, night and price read.',
      'Warnings mark records that failed a validation rule.'
    ]
  },
  settings: {
    id: 'settings', label: 'Settings', title: 'Settings & Configuration', group: 'Data & settings',
    description: 'application configuration and integration status.',
    banner: 5,
    bannerProperty: 'Housr 45 Veriezon',
    takeaways: ['Shows how this dashboard is connected; it does not change collection.']
  }
};

export function isPageId(value: string): value is PageId {
  return (PAGE_IDS as readonly string[]).includes(value);
}

/** The page a location hash points at ("#overview?property=…" → "overview"); unknown → overview. */
export function pageFromHash(hash: string): PageId {
  const id = hash.replace(/^#/, '').split('?')[0];
  return isPageId(id) ? id : 'overview';
}
