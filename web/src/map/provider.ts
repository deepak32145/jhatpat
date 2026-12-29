import { create } from 'zustand';
import type { Provider } from './engine.ts';

/**
 * One provider for the whole app: Google Maps with a key, otherwise OpenStreetMap. Never both at once, because
 * Google does not allow its maps next to another provider's.
 */
export const useProvider = create<{ provider: Provider | null }>()(() => ({ provider: null }));

const switchToOsm = async () => {
  const { osm } = await import('./osm.ts');
  useProvider.setState({ provider: osm });
};

let started = false;
export async function startProvider(): Promise<void> {
  if (started) return;
  started = true;
  const key = import.meta.env.VITE_GOOGLE_MAPS_KEY;
  if (!key) return switchToOsm();
  try {
    const { loadGoogle } = await import('./google.ts');
    const provider = await loadGoogle(key, () => {
      console.warn('Google Maps refused the key; using OpenStreetMap. Google gives the reason above.');
      void switchToOsm();
    });
    // The key may have been refused already.
    useProvider.setState((now) => (now.provider ? now : { provider }));
  } catch (e) {
    console.warn('Using OpenStreetMap:', e);
    await switchToOsm();
  }
}
