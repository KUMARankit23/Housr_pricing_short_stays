import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { EMBEDDERS, READY_MESSAGE, SIGN_IN_MESSAGE, embedderOrigins, isEmbedder, useEmbedSignIn } from '../useEmbedSignIn';
import { authService } from '../../services/authService';

const FOUNDER = 'https://housr-founder-dashboard.vercel.app';

/** Pretend this window sits in a frame of `parentOrigin`'s page. */
function framedBy(parentOrigin: string) {
  const parent = { postMessage: vi.fn() } as unknown as Window;
  vi.spyOn(window, 'parent', 'get').mockReturnValue(parent);
  Object.defineProperty(document, 'referrer', { value: parentOrigin ? `${parentOrigin}/dashboard.html` : '', configurable: true });
  return parent;
}

function message(origin: string, source: unknown, data: unknown) {
  window.dispatchEvent(new MessageEvent('message', { origin, source: source as Window, data }));
}

describe('useEmbedSignIn (sign-in handed over by the founder dashboard)', () => {
  let login: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { login = vi.spyOn(authService, 'login').mockResolvedValue({ ok: true, message: 'ok' }); });
  afterEach(() => { vi.restoreAllMocks(); Object.defineProperty(document, 'referrer', { value: '', configurable: true }); });

  it('knows which pages may frame it', () => {
    expect(isEmbedder(FOUNDER)).toBe(true);
    expect(isEmbedder('https://founder.housr.in')).toBe(true);
    expect(isEmbedder('http://localhost:4431')).toBe(true);
    expect(isEmbedder('https://evil.example')).toBe(false);
    expect(isEmbedder('https://housr-founder-dashboard.vercel.app.evil.example')).toBe(false);
  });

  it('not in a frame: no parent origin, nothing posted', () => {
    expect(embedderOrigins()).toEqual([]);
    renderHook(() => useEmbedSignIn(true, vi.fn()));
    expect(login).not.toHaveBeenCalled();
  });

  it('framed by the founder dashboard: says ready, signs in with the credentials it sends, then calls back', async () => {
    const parent = framedBy(FOUNDER);
    const done = vi.fn();
    renderHook(() => useEmbedSignIn(true, done));
    expect(parent.postMessage).toHaveBeenCalledWith({ type: READY_MESSAGE }, FOUNDER);

    message(FOUNDER, parent, { type: SIGN_IN_MESSAGE, userId: ' team@housr.in ', password: 'secret' });
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(login).toHaveBeenCalledWith('team@housr.in', 'secret');
  });

  it('ignores credentials from any other origin or window, and malformed messages', async () => {
    const parent = framedBy(FOUNDER);
    renderHook(() => useEmbedSignIn(true, vi.fn()));
    message('https://evil.example', parent, { type: SIGN_IN_MESSAGE, userId: 'a', password: 'b' });
    message(FOUNDER, {}, { type: SIGN_IN_MESSAGE, userId: 'a', password: 'b' });
    message(FOUNDER, parent, { type: SIGN_IN_MESSAGE, userId: 1, password: 'b' });
    message(FOUNDER, parent, { type: 'other' });
    await new Promise(r => setTimeout(r, 20));
    expect(login).not.toHaveBeenCalled();
  });

  it('parent hides its address (no-referrer): says ready to every allowed page, accepts credentials from the one that answers', async () => {
    const parent = framedBy('');
    const done = vi.fn();
    renderHook(() => useEmbedSignIn(true, done));
    for (const origin of EMBEDDERS) expect(parent.postMessage).toHaveBeenCalledWith({ type: READY_MESSAGE }, origin);
    expect(parent.postMessage).toHaveBeenCalledTimes(EMBEDDERS.length);
    message('https://evil.example', parent, { type: SIGN_IN_MESSAGE, userId: 'a', password: 'b' });
    message('https://founder.housr.in', parent, { type: SIGN_IN_MESSAGE, userId: 'team', password: 'pw' });
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(login).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledWith('team', 'pw');
  });

  it('framed by a page that is not allowed: stays quiet', () => {
    const parent = framedBy('https://evil.example');
    renderHook(() => useEmbedSignIn(true, vi.fn()));
    expect(parent.postMessage).not.toHaveBeenCalled();
    message('https://evil.example', parent, { type: SIGN_IN_MESSAGE, userId: 'a', password: 'b' });
    expect(login).not.toHaveBeenCalled();
  });

  it('a failed sign-in leaves the form alone (no callback)', async () => {
    const parent = framedBy(FOUNDER);
    login.mockRejectedValue(new Error('Wrong ID or password.'));
    const done = vi.fn();
    renderHook(() => useEmbedSignIn(true, done));
    message(FOUNDER, parent, { type: SIGN_IN_MESSAGE, userId: 'a', password: 'b' });
    await waitFor(() => expect(login).toHaveBeenCalled());
    await new Promise(r => setTimeout(r, 20));
    expect(done).not.toHaveBeenCalled();
  });

  it('does nothing once signed in (disabled)', () => {
    const parent = framedBy(FOUNDER);
    renderHook(() => useEmbedSignIn(false, vi.fn()));
    expect(parent.postMessage).not.toHaveBeenCalled();
  });
});
