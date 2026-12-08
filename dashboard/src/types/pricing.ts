export interface PricingRecord {
  capturedAt: string;
  checkin: string;
  checkout: string;
  property: string;
  city: string;
  site: 'housr' | 'makemytrip' | 'goibibo';
  plan?: string;
  listed?: number;
  propertyDiscount?: number;
  afterDiscount?: number;
  couponName?: string;
  couponAmount?: number;
  taxes?: number;
  final?: number;
  computedTotal?: number;
  mismatch?: string;
  soldOut: 'YES' | 'NO' | 'UNKNOWN';
  loggedIn?: string;
}

export interface PropertyPricing {
  property: string;
  city: string;
  checkin: string;
  checkout: string;
  housr?: OTAPrice;
  makemytrip?: OTAPrice;
  goibibo?: OTAPrice;
  lowestOta?: { channel: string; price: number };
  updated: string;
}

export interface OTAPrice {
  listed?: number;
  afterDiscount?: number;
  couponAmount?: number;
  taxes?: number;
  final?: number;
  status: 'available' | 'sold_out' | 'unknown';
}

export interface PricingInsight {
  type: 'opportunity' | 'warning' | 'info';
  title: string;
  description: string;
  property?: string;
  impact?: 'high' | 'medium' | 'low';
}
