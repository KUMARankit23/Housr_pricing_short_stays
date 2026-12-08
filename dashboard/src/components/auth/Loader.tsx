/**
 * Loader - Initial auth check UI
 * 
 * Features:
 * - Visible only if loading takes >200ms
 * - Shows error state with retry button
 * - Respects prefers-reduced-motion
 * - role="status" for accessibility
 * - Fade-out animation using CSS tokens
 */

import { useState, useEffect } from 'react';
import '../../styles/tokens.css';

interface LoaderProps {
  isLoading: boolean;
  error?: Error | null;
  onRetry?: () => void;
}

export const Loader = ({ isLoading, error, onRetry }: LoaderProps) => {
  const [showLoader, setShowLoader] = useState(false);
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Only show the loader if loading lasts longer than 200ms (avoids flicker).
  useEffect(() => {
    if (!isLoading) return;

    const timer = setTimeout(() => {
      setShowLoader(true);
    }, 200);

    return () => {
      clearTimeout(timer);
      setShowLoader(false);
    };
  }, [isLoading]);

  if (!(isLoading && showLoader) && !error) {
    return null;
  }

  return (
    <div
      role="status"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-10"
      style={{
        opacity: showLoader || error ? 1 : 0,
        transition: prefersReducedMotion
          ? 'none'
          : 'opacity 0.3s var(--ease-out)',
        pointerEvents: showLoader || error ? 'auto' : 'none'
      }}
    >
      <div className="bg-surface-1 rounded-lg shadow-lg p-8 max-w-sm mx-4">
        {error ? (
          <div className="text-center">
            <h2 className="text-lg font-semibold text-ink-primary mb-2">
              Unable to load
            </h2>
            <p className="text-sm text-ink-secondary mb-6">
              {error.message || 'An error occurred while loading'}
            </p>
            {onRetry && (
              <button
                onClick={onRetry}
                className="btn-primary"
              >
                Retry
              </button>
            )}
          </div>
        ) : (
          <div className="text-center">
            <div
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-ink-secondary border-t-ink-primary mb-4"
              style={{
                animation: prefersReducedMotion
                  ? 'none'
                  : 'spin 1s linear infinite'
              }}
              aria-hidden="true"
            />
            <p className="text-sm text-ink-secondary">
              Loading...
            </p>
            <style>{`
              @keyframes spin {
                to { transform: rotate(360deg); }
              }
            `}</style>
          </div>
        )}
      </div>
    </div>
  );
};
