import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError, api } from './api.ts';
import { useAuth } from './auth.ts';
import type { User } from './types.ts';

const user = { id: 'u' } as User;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => useAuth.getState().signedIn('old', user));
afterEach(() => vi.unstubAllGlobals());

it('refreshes once for parallel requests, then repeats them', async () => {
  let refreshes = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/auth/refresh')) {
      refreshes++;
      return json(200, { accessToken: 'new', user });
    }
    const { authorization } = init.headers as Record<string, string>;
    return authorization === 'Bearer new' ? json(200, 'ok') : json(401, {});
  });
  expect(await Promise.all([api('/a'), api('/b'), api('/c')])).toEqual(['ok', 'ok', 'ok']);
  expect(refreshes).toBe(1);
});

it('signs out when the session is over', async () => {
  vi.stubGlobal('fetch', async () => json(401, { code: 'UNAUTHORIZED', message: 'Please sign in again.' }));
  await expect(api('/a')).rejects.toMatchObject({ status: 401 });
  expect(useAuth.getState().status).toBe('out');
});

it('keeps the session when the network fails, and explains it', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('failed'); });
  await expect(api('/a')).rejects.toBeInstanceOf(ApiError);
  expect(useAuth.getState().status).toBe('in');
});

it('copes with an HTML error page', async () => {
  vi.stubGlobal('fetch', async () => new Response('<html>', { status: 502 }));
  await expect(api('/a')).rejects.toMatchObject({ status: 502, code: 'UNKNOWN' });
});
