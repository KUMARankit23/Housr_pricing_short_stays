import { useState } from 'react';
import { propertyInitials, propertyPhoto } from '../../lib/propertyPhotos';

interface PropertyPhotoProps {
  name: string;
  /** cover: wide image at the top of a card; avatar: small square next to a name */
  variant?: 'cover' | 'avatar';
  className?: string;
}

/**
 * A real photo of the Housr property (see lib/propertyPhotos). When there is no published photo,
 * or it fails to load, shows a brand-gradient tile with the property's initials instead.
 */
export const PropertyPhoto: React.FC<PropertyPhotoProps> = ({ name, variant = 'cover', className = '' }) => {
  const src = propertyPhoto(name);
  const [failed, setFailed] = useState(false);
  const base = variant === 'cover' ? 'property-cover' : 'property-avatar';

  if (!src || failed) {
    return (
      <div className={`${base} property-fallback ${className}`} aria-hidden="true">
        <span>{propertyInitials(name)}</span>
      </div>
    );
  }
  return (
    <div className={`${base} ${className}`}>
      <img src={src} alt={variant === 'cover' ? `${name}, photo` : ''} loading="lazy" decoding="async" onError={() => setFailed(true)} />
    </div>
  );
};
