/**
 * Display text for every page: tab label, header title, banner line and the "How to read this
 * page" tips. Written in plain words (a 12-year-old should understand every line).
 * Presentation only: nothing here changes what a page loads or computes.
 *
 * Layout (13 Dec 2026): Home is one page with everything about one night (tiles, one row per
 * property, the chosen property's scoreboard). The three simple tables (MAIN_TABS: Prices,
 * Competitors, Reviews) and every chart, analysis and setup page (MORE_GROUPS) sit under "More"
 * in the sidebar.
 */
export const PAGE_IDS = [
  'home',
  'forecast',
  'prices',
  'comps',
  'reviews',
  'overview',
  'compsets',
  'ratings',
  'pricing',
  'intelligence',
  'analytics',
  'management',
  'logs',
  'settings'
] as const;

export type PageId = typeof PAGE_IDS[number];

export interface PageMeta {
  id: PageId;
  /** Tab / menu label */
  label: string;
  /** Header title */
  title: string;
  /** Small line under the tab label */
  hint: string;
  /** Still being tested: shows a "Beta" badge next to the label and title. */
  beta?: boolean;
  /** One line shown in the banner */
  description: string;
  /** How to read the page (shown in the "How to read this page" bar) */
  takeaways: string[];
  /** Fallback banner photo: public/brand/banners/housr-<n>.webp (real Housr rooms, from housrstays.com) */
  banner: BannerPhoto;
  /** The Housr property shown in the banner (its cover photo, see lib/propertyPhotos) */
  bannerProperty: string;
}

export type BannerPhoto = 1 | 2 | 3 | 4 | 5 | 6;
export const bannerUrl = (n: BannerPhoto) => `/brand/banners/housr-${n}.webp`;

/** The page shown when none is chosen. */
export const HOME_PAGE: PageId = 'home';
/** Our prices for the next nights; its own button in the sidebar, right under Home. */
export const FORECAST_PAGE: PageId = 'forecast';
/** The three simple tables (first group under "More"). */
export const MAIN_TABS: PageId[] = ['prices', 'comps', 'reviews'];
/** Everything else, in the "More" menu, in groups. */
export const MORE_GROUPS: { title: string; pages: PageId[] }[] = [
  { title: 'Charts & analysis', pages: ['overview', 'compsets', 'ratings', 'analytics', 'intelligence'] },
  { title: 'Data & setup', pages: ['pricing', 'management', 'logs', 'settings'] }
];
export const MORE_PAGES: PageId[] = MORE_GROUPS.flatMap(g => g.pages);

export const PAGES: Record<PageId, PageMeta> = {
  home: {
    id: 'home', label: 'Home', title: 'Tonight', hint: 'Everything about one night',
    description: 'prices, nearby hotels, rooms and guest rating for one night.',
    banner: 1, bannerProperty: 'Housr 78 Madhapur',
    takeaways: ['Pick a night in the bar on top.', 'Click a property to see its numbers.']
  },
  forecast: {
    id: 'forecast', label: 'Forecast', title: 'Forecast', hint: 'Our next 10 nights',
    description: 'our prices for the next 10 nights on every website.',
    banner: 1, bannerProperty: 'Housr 78 Madhapur',
    takeaways: ['Each column is one night. Green = the cheapest website that night.']
  },
  prices: {
    id: 'prices', label: 'Prices', title: 'Prices', hint: 'What we cost',
    description: 'the price of one night at each property.',
    banner: 1, bannerProperty: 'Housr 78 Madhapur',
    takeaways: ['Use the arrows to pick a night.', 'Green = the cheapest place to book that property.']
  },
  comps: {
    id: 'comps', label: 'Competitors', title: 'Competitor prices', hint: 'Nearby hotels’ prices',
    description: 'our price next to the nearby hotels’ prices.',
    banner: 4, bannerProperty: 'Housr Q City',
    takeaways: ['Each box is one of our properties (on top) and the hotels near it.', 'Green = the cheapest in that column.']
  },
  reviews: {
    id: 'reviews', label: 'Reviews', title: 'Reviews', hint: 'Guest stars', beta: true,
    description: 'the stars guests give each property.',
    banner: 2, bannerProperty: 'Housr Sector 42',
    takeaways: ['Stars are out of 5. More stars is better.']
  },
  overview: {
    id: 'overview', label: 'Price charts', title: 'Price charts', hint: 'Summary and charts for one night',
    description: 'what one night at each Housr property costs on our own site, MakeMyTrip and Goibibo.',
    banner: 1,
    bannerProperty: 'Housr 78 Madhapur',
    takeaways: [
      'Pick a night at the top. Every number on this page is for that night.',
      'Each property shows three prices: our own Housr site, MakeMyTrip and Goibibo. "Cheapest" marks the lowest one.',
      'Click a box at the top (for example "We are cheapest") to see only those properties.'
    ]
  },
  compsets: {
    id: 'compsets', label: 'Competitor analysis', title: 'Competitor analysis', hint: 'Price score, alerts, trends',
    description: 'are we cheaper or more expensive than the hotels near each Housr property?',
    banner: 4,
    bannerProperty: 'Housr Q City',
    takeaways: [
      'Each card is one Housr property and the hotels near it, on the same website and the same night.',
      'Price score = our price ÷ the middle price of the nearby hotels. 1.00 means the same price, below 1 means we are cheaper, above 1 means we cost more.',
      'Sold-out hotels are left out of the score. A card with no score tells you why.',
      'Use "Manage comp sets" to add a hotel or fix its link. Back takes you to the cards again.'
    ]
  },
  ratings: {
    id: 'ratings', label: 'Review charts', title: 'Review charts', hint: 'Ratings over time, comments', beta: true,
    description: 'the stars and comments guests give us on MakeMyTrip and Goibibo.',
    banner: 2,
    bannerProperty: 'Housr Sector 42',
    takeaways: [
      'Stars are out of 5. More stars is better.',
      'Use the filters at the top to pick a time, a city, a property or a website. Everything below follows them.'
    ]
  },
  pricing: {
    id: 'pricing', label: 'Price table', title: 'Price table', hint: 'Every price, site by site',
    description: 'every price we read for the chosen night, one row per property and website.',
    banner: 2,
    bannerProperty: 'Housr 38 Kondapur',
    takeaways: [
      'Each row is one property on one website, from the last time we checked.',
      'Sold out is shown as "Sold out", never as ₹0.',
      'Download CSV saves exactly the rows you see.'
    ]
  },
  intelligence: {
    id: 'intelligence', label: 'Price gaps', title: 'Price gaps', hint: 'Our site vs. booking sites',
    description: 'how far our own site’s price is from MakeMyTrip and Goibibo for the same property.',
    banner: 3,
    bannerProperty: 'Housr Sector 42',
    takeaways: [
      'A gap compares our own site with MakeMyTrip and Goibibo, same property, same night.',
      'Warnings mark prices that look wrong and should be checked before you act on them.'
    ]
  },
  analytics: {
    id: 'analytics', label: 'Price history', title: 'Price history', hint: 'How prices changed',
    description: 'how our prices went up and down over past nights.',
    banner: 5,
    bannerProperty: 'Housr Wakad',
    takeaways: [
      'Pick a property and a time period to see its prices over time.',
      'A break in a line means we have no price for that night, not that the price was ₹0.'
    ]
  },
  management: {
    id: 'management', label: 'Properties & links', title: 'Properties & links', hint: 'Our list of properties',
    description: 'our properties and the website links the price collector opens.',
    banner: 6,
    bannerProperty: 'Housr 49 Spaze IT',
    takeaways: [
      'Only properties that are switched on get their prices collected.',
      'If a website link is missing, that website is skipped for the property.'
    ]
  },
  logs: {
    id: 'logs', label: 'Data log', title: 'Data log', hint: 'Every saved price',
    description: 'every price the collector saved, newest first, with warnings.',
    banner: 3,
    bannerProperty: 'Housr 38 Medanta',
    takeaways: [
      'Newest first. Each row shows the website, property, night and price.',
      'A warning means the price broke one of our checks.'
    ]
  },
  settings: {
    id: 'settings', label: 'Settings', title: 'Settings', hint: 'How it is connected',
    description: 'how this dashboard is connected.',
    banner: 5,
    bannerProperty: 'Housr 36 Coliving',
    takeaways: ['This page only shows the connection. It does not change what gets collected.']
  }
};

export function isPageId(value: string): value is PageId {
  return (PAGE_IDS as readonly string[]).includes(value);
}

/** The page a location hash points at ("#overview?property=…" → "overview"); unknown → Home. */
export function pageFromHash(hash: string): PageId {
  const id = hash.replace(/^#/, '').split('?')[0];
  return isPageId(id) ? id : HOME_PAGE;
}
