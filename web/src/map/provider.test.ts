import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const google = { name: 'google' };
let refuse: () => void;
let load: () => Promise<object>;
vi.mock('./google.ts', () => ({
  loadGoogle: (_key: string, refused: () => void) => {
    refuse = refused;
    return load();
  },
}));

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  load = async () => google;
});
afterEach(() => vi.unstubAllEnvs());

async function start(key: string) {
  vi.stubEnv('VITE_GOOGLE_MAPS_KEY', key);
  const { startProvider, useProvider } = await import('./provider.ts');
  await startProvider();
  await startProvider();
  return () => useProvider.getState().provider?.name;
}

it('uses OpenStreetMap without a key', async () => {
  expect((await start(''))()).toBe('osm');
});

it('uses Google with a key, and leaves it when the key is refused later', async () => {
  const name = await start('KEY');
  expect(name()).toBe('google');
  refuse();
  await vi.waitFor(() => expect(name()).toBe('osm'));
});

it('stays with OpenStreetMap when the key is refused while loading', async () => {
  const { useProvider } = await import('./provider.ts');
  load = async () => {
    refuse();
    await vi.waitFor(() => expect(useProvider.getState().provider).not.toBeNull());
    return google;
  };
  expect((await start('KEY'))()).toBe('osm');
});

it('uses OpenStreetMap when Google cannot be loaded', async () => {
  load = () => Promise.reject(new Error('blocked'));
  expect((await start('KEY'))()).toBe('osm');
});
