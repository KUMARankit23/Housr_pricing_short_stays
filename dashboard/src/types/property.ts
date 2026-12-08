export interface Property {
  id: string;
  name: string;
  city: string;
  housrUrl?: string | null;
  mmtUrl?: string | null;
  goibiboUrl?: string | null;
  housrPropertyId?: string | number | null;
  makemytripId?: string | number | null;
  goibiboId?: string | number | null;
  notes?: string | null;
  active: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface PropertyFormData {
  name: string;
  city: string;
  housrUrl?: string;
  mmtUrl?: string;
  goibiboUrl?: string;
}
