/**
 * SignIn - one screen: ID + password.
 *
 * - The API sets an HttpOnly session cookie on success; nothing is stored in the browser.
 * - Errors are shown in an aria-live alert with the message from authService
 *   (wrong ID/password, too many attempts, server not set up, offline).
 * - 44px tap targets, visible focus, show/hide password.
 */

import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import { authService } from '../../services/authService';
import { HousrLogo } from '../brand/HousrLogo';
import '../../styles/tokens.css';

interface SignInProps {
  onSuccess: () => void;
  onCancel?: () => void;
}

const CURRENT_YEAR = new Date().getFullYear();

export const SignIn = ({ onSuccess }: SignInProps) => {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const idRef = useRef<HTMLInputElement>(null);

  useEffect(() => { idRef.current?.focus(); }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!userId.trim() || !password) {
      setError('Enter your ID and password.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await authService.login(userId.trim(), password);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Sign-in failed. Please try again.');
      setPassword('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center px-4"
      style={{ background: 'radial-gradient(60% 50% at 15% 10%, var(--brand-blush), transparent 70%), radial-gradient(50% 45% at 90% 90%, var(--brand-mint), transparent 70%), var(--bg-canvas)' }}
    >
      <div className="w-full max-w-md">
        <div className="rounded-lg p-8 sm:p-10" style={{ backgroundColor: 'var(--bg-surface-1)', boxShadow: 'var(--shadow-lg)' }}>
          <div className="mb-8 flex flex-col items-center text-center">
            <h1 className="m-0"><HousrLogo height={40} /></h1>
            <p className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-ink-muted">Pricing Intelligence</p>
          </div>

          {error && (
            <div role="alert" aria-live="polite" className="mb-4 rounded-md border p-3 text-sm"
              style={{ backgroundColor: 'var(--danger-bg)', borderColor: 'var(--danger-border)', color: 'var(--danger-fg)' }}>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4" aria-busy={loading}>
            <label className="field" htmlFor="user-id">
              <span className="text-sm font-medium text-ink-primary">ID</span>
              <input
                ref={idRef}
                id="user-id"
                className="input"
                type="text"
                value={userId}
                onChange={e => setUserId(e.target.value)}
                placeholder="Your sign-in ID"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={100}
                aria-invalid={Boolean(error) || undefined}
                disabled={loading}
                style={{ minHeight: 44 }}
              />
            </label>

            <label className="field" htmlFor="password">
              <span className="text-sm font-medium text-ink-primary">Password</span>
              <span className="relative block">
                <input
                  id="password"
                  className="input w-full pr-12"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  maxLength={256}
                  aria-invalid={Boolean(error) || undefined}
                  disabled={loading}
                  style={{ minHeight: 44 }}
                />
                <button
                  type="button"
                  className="icon-btn absolute right-1 top-1/2 h-10 w-10 -translate-y-1/2"
                  onClick={() => setShowPassword(v => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  disabled={loading}
                >
                  {showPassword ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
                </button>
              </span>
            </label>

            <button type="submit" className="btn btn-primary w-full justify-center" disabled={loading} style={{ minHeight: 44 }}>
              {loading
                ? <><Loader2 aria-hidden="true" size={18} className="animate-spin" /> Signing in…</>
                : <><LogIn aria-hidden="true" size={18} /> Sign in</>}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-ink-muted">© {CURRENT_YEAR} Housr. All rights reserved.</p>
      </div>
    </div>
  );
};
