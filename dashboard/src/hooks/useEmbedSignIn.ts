/**
 * Sign-in handed over by the Housr founder dashboard.
 *
 * The founder dashboard shows this app inside a frame (see dashboard/vercel.json frame-ancestors) and
 * holds the short-stays team ID + password. While this app is on the sign-in screen inside such a frame
 * it tells its parent "ready"; the parent answers with the ID and password, and the app signs in with
 * them exactly as the form would. Nothing is stored here.
 *
 * Rules:
 * - Only a parent at one of EMBEDDERS is spoken to or listened to (origin checked both ways;
 *   the credentials message must come from window.parent itself).
 * - Not inside a frame, or the parent is somewhere else: nothing happens, the form is shown as usual.
 */
import { useEffect } from 'react';
import { authService } from '../services/authService';

export const READY_MESSAGE = 'housr-embed-ready';
export const SIGN_IN_MESSAGE = 'housr-embed-signin';

/** Pages allowed to hand over a sign-in. Keep in step with frame-ancestors in dashboard/vercel.json. */
export const EMBEDDERS = ['https://housr-founder-dashboard.vercel.app', 'https://founder.housr.in'];

export function isEmbedder(origin: string): boolean {
  return EMBEDDERS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin);
}

/** The parent page's origin when this app is framed by an allowed page, else null. */
export function embedderOrigin(win: Window = window, referrer: string = document.referrer): string | null {
  if (win.parent === win) return null;
  try {
    const origin = new URL(referrer).origin;
    return isEmbedder(origin) ? origin : null;
  } catch {
    return null;
  }
}

/** While `enabled` (the app is on the sign-in screen), accept a sign-in from the founder dashboard. */
export function useEmbedSignIn(enabled: boolean, onSignedIn: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    const parentOrigin = embedderOrigin();
    if (!parentOrigin) return;
    let busy = false;

    const onMessage = async (event: MessageEvent) => {
      if (event.origin !== parentOrigin || event.source !== window.parent) return;
      const data = event.data as { type?: unknown; userId?: unknown; password?: unknown } | null;
      if (!data || data.type !== SIGN_IN_MESSAGE || typeof data.userId !== 'string' || typeof data.password !== 'string') return;
      if (busy) return;
      busy = true;
      try {
        await authService.login(data.userId.trim(), data.password);
        onSignedIn();
      } catch {
        // The form stays on screen; the person can sign in by hand.
      } finally {
        busy = false;
      }
    };

    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: READY_MESSAGE }, parentOrigin);
    return () => window.removeEventListener('message', onMessage);
  }, [enabled, onSignedIn]);
}
