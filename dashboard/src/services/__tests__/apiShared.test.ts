import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, apiGetShared, clearSharedGets } from '../api';

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('apiGetShared', () => {
  afterEach(() => { vi.unstubAllGlobals(); clearSharedGets(); });

  it('shares one request between callers and gives each its own readable body', async () => {
    const fetchMock = vi.fn(async () => ok([1, 2]));
    vi.stubGlobal('fetch', fetchMock);
    const [a, b] = await Promise.all([apiGetShared('/reviews'), apiGetShared('/reviews')]);
    expect(await a.json()).toEqual([1, 2]);
    expect(await b.json()).toEqual([1, 2]);
    expect((await (await apiGetShared('/reviews')).json())).toEqual([1, 2]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('drops failed answers so the next caller retries', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { status: 504 }))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(ok(['fresh']));
    vi.stubGlobal('fetch', fetchMock);
    expect((await apiGetShared('/properties')).status).toBe(504);
    await expect(apiGetShared('/properties')).rejects.toThrow('offline');
    expect(await (await apiGetShared('/properties')).json()).toEqual(['fresh']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('a write clears shared answers so the next read is fresh', async () => {
    const fetchMock = vi.fn(async () => ok(['x']));
    vi.stubGlobal('fetch', fetchMock);
    await apiGetShared('/properties');
    await apiFetch('/properties', { method: 'POST', body: '{}' });
    await apiGetShared('/properties');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
