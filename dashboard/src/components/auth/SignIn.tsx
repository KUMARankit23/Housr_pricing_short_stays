/**
 * SignIn - Two-screen authentication form with integrated loader
 * 
 * Screen 1: Phone (tel) + Password
 * Screen 2: 6-digit code from an authenticator app (TOTP)
 * 
 * Features:
 * - Integrated spinner loader during auth operations
 * - Generic error messages (security)
 * - Focus moves to first field on screen change
 * - Design-system tokens and classes
 * - Accessibility: aria-live errors, autocomplete hints
 * - Smooth transitions between screens
 * - Progress indication for multi-step auth
 */

import { useState, useRef, useEffect } from 'react';
import { authService } from '../../services/authService';
import { HousrLogo } from '../brand/HousrLogo';
import '../../styles/tokens.css';

interface SignInProps {
  onSuccess: () => void;
  onCancel?: () => void;
}

type Screen = 'credentials' | 'code';

const CURRENT_YEAR = new Date().getFullYear();

export const SignIn = ({ onSuccess }: SignInProps) => {
  const [screen, setScreen] = useState<Screen>('credentials');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [challengeId, setChallengeId] = useState('');

  const phoneInputRef = useRef<HTMLInputElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Focus on first field when screen changes
  useEffect(() => {
    if (screen === 'credentials') {
      phoneInputRef.current?.focus();
    } else if (screen === 'code') {
      codeInputRef.current?.focus();
    }
  }, [screen]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await authService.login(phone, password);
      setChallengeId(response.challenge_id);
      setCode('');
      setScreen('code');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await authService.verify(challengeId, code);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'That code is not valid. Please try again.');
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  const handleBackToCredentials = () => {
    setScreen('credentials');
    setCode('');
    setError('');
  };

  return (
    <div 
      className="min-h-screen flex items-center justify-center px-4"
      style={{ background: 'radial-gradient(60% 50% at 15% 10%, var(--brand-blush), transparent 70%), radial-gradient(50% 45% at 90% 90%, var(--brand-mint), transparent 70%), var(--bg-canvas)' }}
    >
      <div className="w-full max-w-md">
        {/* Main Card */}
        <div 
          className="rounded-lg p-8 sm:p-10"
          style={{
            backgroundColor: 'var(--bg-surface-1)',
            boxShadow: 'var(--shadow-lg)',
            position: 'relative',
            overflow: 'hidden'
          }}
        >
          {/* Loading Overlay */}
          {loading && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'var(--bg-overlay)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 50,
                opacity: 1,
                transition: prefersReducedMotion ? 'none' : 'opacity 0.3s var(--ease-out)',
                pointerEvents: 'auto'
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '12px'
                }}
              >
                {/* Spinner */}
                <div
                  style={{
                    display: 'inline-flex',
                    height: '32px',
                    width: '32px',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '9999px',
                    border: '3px solid',
                    borderColor: 'var(--border-default)',
                    borderTopColor: 'var(--action-bg)',
                    animation: prefersReducedMotion ? 'none' : 'spin 1s linear infinite'
                  }}
                  aria-hidden="true"
                />
                <p 
                  style={{
                    fontSize: 'var(--text-sm)',
                    color: 'var(--text-secondary)',
                    fontWeight: 'var(--weight-medium)'
                  }}
                >
                  {screen === 'credentials' ? 'Signing in...' : 'Verifying...'}
                </p>
              </div>
              <style>{`
                @keyframes spin {
                  to { transform: rotate(360deg); }
                }
              `}</style>
            </div>
          )}

          {/* Header */}
          <div className="mb-8 flex flex-col items-center text-center">
            <h1 className="m-0"><HousrLogo height={40} /></h1>
            <p className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-ink-muted">
              Pricing Intelligence
            </p>
          </div>

          {/* Progress Indicator */}
          {screen === 'code' && (
            <div 
              style={{
                marginBottom: '24px',
                display: 'flex',
                gap: '8px',
                justifyContent: 'center'
              }}
            >
              <div
                style={{
                  height: '4px',
                  flex: 1,
                  borderRadius: 'var(--radius-full)',
                  backgroundColor: 'var(--action-bg)',
                  transition: prefersReducedMotion ? 'none' : 'background-color 0.3s var(--ease-out)'
                }}
              />
              <div
                style={{
                  height: '4px',
                  flex: 1,
                  borderRadius: 'var(--radius-full)',
                  backgroundColor: 'var(--border-default)',
                  transition: prefersReducedMotion ? 'none' : 'background-color 0.3s var(--ease-out)'
                }}
              />
            </div>
          )}

          {/* Error messages - aria-live for screen readers */}
          {error && (
            <div
              role="alert"
              aria-live="polite"
              style={{
                marginBottom: '16px',
                padding: '12px',
                borderRadius: 'var(--radius-md)',
                backgroundColor: 'var(--danger-bg)',
                border: `1px solid var(--danger-border)`,
                animation: prefersReducedMotion ? 'none' : 'slideDown 0.3s var(--ease-out)'
              }}
            >
              <p 
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--danger-fg)',
                  margin: 0
                }}
              >
                {error}
              </p>
              <style>{`
                @keyframes slideDown {
                  from { 
                    opacity: 0;
                    transform: translateY(-8px);
                  }
                  to { 
                    opacity: 1;
                    transform: translateY(0);
                  }
                }
              `}</style>
            </div>
          )}

          {/* Screen 1: Credentials */}
          {screen === 'credentials' && (
            <form 
              onSubmit={handleLogin} 
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div>
                <label 
                  htmlFor="phone" 
                  style={{
                    display: 'block',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--weight-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: '6px'
                  }}
                >
                  Phone Number
                </label>
                <input
                  ref={phoneInputRef}
                  id="phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: 'var(--text-base)',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid var(--border-default)`,
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    transition: prefersReducedMotion ? 'none' : 'all 0.2s var(--ease-out)',
                    boxSizing: 'border-box'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = 'var(--action-bg)';
                    e.target.style.boxShadow = '0 0 0 3px var(--bg-selected)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = 'var(--border-default)';
                    e.target.style.boxShadow = 'none';
                  }}
                  required
                  disabled={loading}
                />
              </div>

              <div>
                <label 
                  htmlFor="password" 
                  style={{
                    display: 'block',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--weight-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: '6px'
                  }}
                >
                  Password
                </label>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: 'var(--text-base)',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid var(--border-default)`,
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    transition: prefersReducedMotion ? 'none' : 'all 0.2s var(--ease-out)',
                    boxSizing: 'border-box'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = 'var(--action-bg)';
                    e.target.style.boxShadow = '0 0 0 3px var(--bg-selected)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = 'var(--border-default)';
                    e.target.style.boxShadow = 'none';
                  }}
                  required
                  disabled={loading}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  fontSize: 'var(--text-base)',
                  fontWeight: 'var(--weight-medium)',
                  borderRadius: 'var(--radius-full)',
                  border: 'none',
                  backgroundColor: 'var(--action-bg)',
                  color: 'var(--text-on-action)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.7 : 1,
                  transition: prefersReducedMotion ? 'none' : 'all 0.2s var(--ease-out)',
                  minHeight: '44px'
                }}
                onMouseEnter={(e) => {
                  if (!loading) {
                    e.currentTarget.style.backgroundColor = 'var(--action-bg-hover)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!loading) {
                    e.currentTarget.style.backgroundColor = 'var(--action-bg)';
                  }
                }}
              >
                Sign In
              </button>
            </form>
          )}

          {/* Screen 2: OTP Code */}
          {screen === 'code' && (
            <form 
              onSubmit={handleVerify}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <p 
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--text-secondary)',
                  margin: '0 0 8px 0'
                }}
              >
                Open your authenticator app (Google Authenticator, Authy or Microsoft Authenticator) and enter the 6-digit code for Housr Dashboard.
              </p>

              <div>
                <label 
                  htmlFor="code" 
                  style={{
                    display: 'block',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--weight-medium)',
                    color: 'var(--text-primary)',
                    marginBottom: '6px'
                  }}
                >
                  Authenticator Code
                </label>
                <input
                  ref={codeInputRef}
                  id="code"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    fontSize: 'var(--text-lg)',
                    textAlign: 'center',
                    letterSpacing: '8px',
                    borderRadius: 'var(--radius-md)',
                    border: `2px solid var(--border-default)`,
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 'var(--weight-semibold)',
                    transition: prefersReducedMotion ? 'none' : 'all 0.2s var(--ease-out)',
                    boxSizing: 'border-box'
                  }}
                  onFocus={(e) => {
                    e.target.style.borderColor = 'var(--action-bg)';
                    e.target.style.boxShadow = '0 0 0 3px var(--bg-selected)';
                  }}
                  onBlur={(e) => {
                    e.target.style.borderColor = 'var(--border-default)';
                    e.target.style.boxShadow = 'none';
                  }}
                  required
                  disabled={loading}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  fontSize: 'var(--text-base)',
                  fontWeight: 'var(--weight-medium)',
                  borderRadius: 'var(--radius-full)',
                  border: 'none',
                  backgroundColor: 'var(--action-bg)',
                  color: 'var(--text-on-action)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.7 : 1,
                  transition: prefersReducedMotion ? 'none' : 'all 0.2s var(--ease-out)',
                  minHeight: '44px'
                }}
                onMouseEnter={(e) => {
                  if (!loading) {
                    e.currentTarget.style.backgroundColor = 'var(--action-bg-hover)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!loading) {
                    e.currentTarget.style.backgroundColor = 'var(--action-bg)';
                  }
                }}
              >
                Verify
              </button>

              <button
                type="button"
                onClick={handleBackToCredentials}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  fontSize: 'var(--text-sm)',
                  fontWeight: 'var(--weight-medium)',
                  borderRadius: 'var(--radius-md)',
                  border: `1px solid var(--border-default)`,
                  backgroundColor: 'transparent',
                  color: 'var(--text-secondary)',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  opacity: loading ? 0.5 : 1,
                  transition: prefersReducedMotion ? 'none' : 'all 0.2s var(--ease-out)',
                  minHeight: '44px'
                }}
                onMouseEnter={(e) => {
                  if (!loading) {
                    e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!loading) {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.color = 'var(--text-secondary)';
                  }
                }}
              >
                ← Back to Phone & Password
              </button>
            </form>
          )}
        </div>

        {/* Footer Info */}
        <p 
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--text-muted)',
            textAlign: 'center',
            marginTop: '24px'
          }}
        >
          © {CURRENT_YEAR} Housr. All rights reserved.
        </p>
      </div>
    </div>
  );
};
