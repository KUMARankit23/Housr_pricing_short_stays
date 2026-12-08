/** The supplied Housr wordmark (public/brand/housr-logo.webp). Never redrawn. */
export function HousrLogo({ height = 28, className = '' }: { height?: number; className?: string }) {
  return (
    <img
      src="/brand/housr-logo.webp"
      alt="Housr"
      height={height}
      style={{ height, width: 'auto' }}
      className={`select-none ${className}`}
      draggable={false}
    />
  );
}
