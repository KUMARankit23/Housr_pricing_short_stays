export interface GuestReview {
  rating: number;
  title: string;
  text: string;
  author: string;
  traveller: string;
  when: string;
}

export interface ReviewSnapshot {
  property: string;
  city: string;
  site: 'makemytrip' | 'goibibo';
  rating: number | null;
  scale: number;
  label: string;
  ratings_count: number | null;
  reviews_count: number | null;
  reviews: GuestReview[];
  updated_at: string;
}
