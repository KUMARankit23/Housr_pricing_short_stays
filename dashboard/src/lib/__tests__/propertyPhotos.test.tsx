import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PROPERTY_PHOTO_FILES, propertyInitials, propertyPhoto } from '../propertyPhotos';
import { PropertyPhoto } from '../../components/brand/PropertyPhoto';
import { PAGES } from '../pageMeta';

describe('propertyPhoto', () => {
  it('finds a property whatever the case, spacing or "Housr" prefix', () => {
    expect(propertyPhoto('Housr 78 Madhapur')).toBe('/brand/properties/housr-78-madhapur.webp');
    expect(propertyPhoto('housr 78  madhapur')).toBe('/brand/properties/housr-78-madhapur.webp');
    expect(propertyPhoto('Benson')).toBe('/brand/properties/housr-benson.webp');
    expect(propertyPhoto('HSR-1')).toBe('/brand/properties/housr-hsr-1.webp');
    expect(propertyPhoto('Housr Coliving South City-I')).toBe('/brand/properties/housr-coliving-south-city-1.webp');
    expect(propertyPhoto('Housr 46 M2K Corp')).toBe('/brand/properties/housr-46-m2k-corp.webp');
    expect(propertyPhoto('M2K Corp')).toBe('/brand/properties/housr-46-m2k-corp.webp');
    expect(propertyPhoto('Homes South City 1')).toBe('/brand/properties/housr-homes-south-city-1.webp');
    expect(propertyPhoto('Housr Phase 1')).toBe('/brand/properties/housr-phase-1.webp');
    expect(propertyPhoto('Housr 50 Sia Life')).toBe('/brand/properties/housr-50-sia-life.webp');
  });

  it('has no photo for unknown or empty names', () => {
    expect(propertyPhoto('Housr 99 Nowhere')).toBeNull();
    expect(propertyPhoto('')).toBeNull();
    expect(propertyPhoto(undefined)).toBeNull();
  });

  it('every banner property has a photo; files are unique', () => {
    for (const page of Object.values(PAGES)) expect(propertyPhoto(page.bannerProperty)).not.toBeNull();
    expect(new Set(PROPERTY_PHOTO_FILES).size).toBe(PROPERTY_PHOTO_FILES.length);
  });

  it('every mapped photo is in public/brand/properties, and every banner fallback too', () => {
    const onDisk = new Set(Object.keys(import.meta.glob(['/public/brand/properties/*.webp', '/public/brand/banners/*.webp'])));
    for (const file of PROPERTY_PHOTO_FILES) expect(onDisk.has(`/public/brand/properties/${file}.webp`), file).toBe(true);
    for (let n = 1; n <= 6; n++) expect(onDisk.has(`/public/brand/banners/housr-${n}.webp`)).toBe(true);
    expect(onDisk.size).toBe(PROPERTY_PHOTO_FILES.length + 6);   // no unused photos shipped
  });

  it('initials for the fallback tile', () => {
    expect(propertyInitials('Housr 78 Madhapur')).toBe('78');
    expect(propertyInitials('Housr Phase 1')).toBe('P1');
    expect(propertyInitials('Vizag')).toBe('VI');
    expect(propertyInitials('')).toBe('H');
  });
});

describe('PropertyPhoto', () => {
  it('shows the photo, and initials when there is none or it fails to load', () => {
    const { rerender, container } = render(<PropertyPhoto name="Housr Q City" />);
    const img = screen.getByRole('img', { name: 'Housr Q City, photo' });
    expect(img).toHaveAttribute('src', '/brand/properties/housr-q-city.webp');
    expect(img).toHaveAttribute('loading', 'lazy');
    fireEvent.error(img);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(container.textContent).toBe('QC');
    rerender(<PropertyPhoto key="none" name="Housr 99 Nowhere" variant="avatar" />);
    expect(container.textContent).toBe('99');
  });
});
